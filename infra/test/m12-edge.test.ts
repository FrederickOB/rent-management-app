import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import type { EnvironmentConfig } from '../config';
import { production } from '../config/production';
import { staging } from '../config/staging';
import { HEALTH } from '../lib/app-contract';
import { ORIGIN_VERIFY_HEADER, originHostname } from '../lib/names';
import { UPTIME_CHECKS } from '../lib/stacks/edge-stack';
import { only, resourcesOf, synth } from './synth';

/** CloudFront's managed AllViewerAndCloudFrontHeaders-2022-06 origin request policy. */
const ALL_VIEWER_AND_CLOUDFRONT_HEADERS = '33f36d7e-f396-46d9-90e0-52428a34d9dc';

describe.each([production, staging])(
  'M12 decision 13 the load balancer is reachable only from CloudFront ($name)',
  (config) => {
    const { templates, stacks } = synth(config);

    it('accepts only the CloudFront origin-facing prefix list, on 443, and nothing else', () => {
      const albGroup = stacks.app.securityGroups.get('alb')!;
      const id = (stacks.app.resolve(albGroup.securityGroupId) as { 'Fn::GetAtt': [string] })[
        'Fn::GetAtt'
      ][0];
      const [, group] = only(
        resourcesOf(templates.app, 'AWS::EC2::SecurityGroup').filter(
          ([logicalId]) => logicalId === id,
        ),
      );
      expect(group.Properties?.SecurityGroupIngress).toBeUndefined();
      const ingress = resourcesOf(templates.app, 'AWS::EC2::SecurityGroupIngress')
        .filter(([, rule]) => JSON.stringify(rule.Properties?.GroupId).includes(`"${id}"`))
        .map(([, rule]) => rule.Properties);
      expect(ingress).toEqual([
        {
          Description: 'CloudFront origin-facing addresses only',
          FromPort: 443,
          GroupId: { 'Fn::GetAtt': [id, 'GroupId'] },
          IpProtocol: 'tcp',
          SourcePrefixListId: config.cloudFrontOriginPrefixListId,
          ToPort: 443,
        },
      ]);
      templates.app.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', {
        LoadBalancerAttributes: Match.arrayWith([
          { Key: 'routing.http.drop_invalid_header_fields.enabled', Value: 'true' },
        ]),
      });
    });

    it('refuses any request without the secret origin header: the default answer is 403', () => {
      templates.app.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
        Port: 443,
        Protocol: 'HTTPS',
        DefaultActions: [
          Match.objectLike({
            Type: 'fixed-response',
            FixedResponseConfig: Match.objectLike({ StatusCode: '403' }),
          }),
        ],
      });
      const rules = resourcesOf(templates.app, 'AWS::ElasticLoadBalancingV2::ListenerRule');
      expect(rules).toHaveLength(3);
      for (const [, rule] of rules) {
        const conditions = JSON.stringify(rule.Properties?.Conditions);
        expect(conditions).toContain(`"HttpHeaderName":"${ORIGIN_VERIFY_HEADER}"`);
        expect(conditions).toContain(
          `{{resolve:secretsmanager:/${config.name}/rent/edge/origin-verify-v1:SecretString:::}}`,
        );
        expect(conditions).toContain('"Field":"host-header"');
      }
    });

    it('CloudFront adds the secret header and forwards CloudFront-Viewer-Address to every dynamic site', () => {
      const distributions = resourcesOf(templates.edge, 'AWS::CloudFront::Distribution');
      expect(distributions).toHaveLength(4);
      let dynamic = 0;
      for (const [, distribution] of distributions) {
        const settings = distribution.Properties?.DistributionConfig as {
          Origins: {
            DomainName: unknown;
            CustomOriginConfig?: Record<string, unknown>;
            OriginCustomHeaders?: { HeaderName: string; HeaderValue: string }[];
          }[];
          DefaultCacheBehavior: { OriginRequestPolicyId?: string };
          ViewerCertificate: { MinimumProtocolVersion: string };
          WebACLId: unknown;
        };
        expect(settings.ViewerCertificate.MinimumProtocolVersion).toBe('TLSv1.2_2021');
        expect(settings.WebACLId).toBeDefined();
        const origin = only(settings.Origins);
        if (origin.DomainName !== originHostname(config)) continue;
        dynamic += 1;
        expect(origin.CustomOriginConfig).toMatchObject({
          OriginProtocolPolicy: 'https-only',
          OriginSSLProtocols: ['TLSv1.2'],
        });
        expect(origin.OriginCustomHeaders?.map((h) => h.HeaderName)).toEqual([
          ORIGIN_VERIFY_HEADER,
        ]);
        expect(settings.DefaultCacheBehavior.OriginRequestPolicyId).toBe(
          ALL_VIEWER_AND_CLOUDFRONT_HEADERS,
        );
      }
      expect(dynamic).toBe(3);
    });

    it('serves the tenant web build from S3 through origin access control, with HSTS on subdomains', () => {
      templates.edge.hasResourceProperties(
        'AWS::CloudFront::OriginAccessControl',
        Match.anyValue(),
      );
      templates.edge.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
        ResponseHeadersPolicyConfig: Match.objectLike({
          SecurityHeadersConfig: Match.objectLike({
            StrictTransportSecurity: Match.objectLike({ IncludeSubdomains: true, Preload: false }),
          }),
        }),
      });
    });
  },
);

describe('M12 decision 12 WAF on CloudFront', () => {
  const blocking: EnvironmentConfig = { ...production, waf: { ...production.waf, mode: 'block' } };

  it.each([
    ['staging', staging, 'Count'],
    ['production for its first two weeks', production, 'Count'],
    ['production once switched to block', blocking, 'Block'],
  ] as const)(
    '%s: managed common and known-bad-inputs rules, and per-address rate rules',
    (_label, config, mode) => {
      const { templates } = synth(config);
      const acl = only(resourcesOf(templates.edge, 'AWS::WAFv2::WebACL'));
      const props = acl[1].Properties as {
        Scope: string;
        Rules: {
          Name: string;
          Action?: Record<string, unknown>;
          OverrideAction?: Record<string, unknown>;
          Statement: Record<string, unknown>;
        }[];
      };
      expect(props.Scope).toBe('CLOUDFRONT');
      const byName = new Map(props.Rules.map((r) => [r.Name, r]));
      expect([...byName.keys()]).toEqual([
        'aws-common',
        'aws-known-bad-inputs',
        'rate-sign-in',
        'rate-one-time-codes',
        'rate-links-pages',
      ]);
      for (const group of ['aws-common', 'aws-known-bad-inputs']) {
        expect(Object.keys(byName.get(group)!.OverrideAction!)).toEqual([
          mode === 'Block' ? 'None' : 'Count',
        ]);
      }
      for (const rate of ['rate-sign-in', 'rate-one-time-codes', 'rate-links-pages']) {
        const rule = byName.get(rate)!;
        expect(Object.keys(rule.Action!)).toEqual([mode]);
        expect(rule.Statement).toMatchObject({ RateBasedStatement: { AggregateKeyType: 'IP' } });
      }
      expect(JSON.stringify(byName.get('rate-sign-in'))).toContain('/api/auth/sign-in/');
      expect(JSON.stringify(byName.get('rate-one-time-codes'))).toContain(
        '/api/auth/phone-number/',
      );
      expect(JSON.stringify(byName.get('rate-links-pages'))).toContain(config.hostnames.links);
    },
  );
});

describe('M12 decision 11 an alarm for every uptime check', () => {
  it.each([production, staging])(
    '$name: each Route 53 health check has an alarm that pages the topic',
    (config) => {
      const { templates } = synth(config);
      const checks = resourcesOf(templates.edge, 'AWS::Route53::HealthCheck');
      expect(checks).toHaveLength(UPTIME_CHECKS.length);
      const paths = checks.map(([, c]) => {
        const settings = c.Properties?.HealthCheckConfig as Record<string, unknown>;
        expect(settings).toMatchObject({
          Type: 'HTTPS',
          RequestInterval: 30,
          EnableSNI: true,
          Port: 443,
        });
        return `${settings.FullyQualifiedDomainName as string}${settings.ResourcePath as string}`;
      });
      expect(paths.sort()).toEqual(
        [
          `${config.hostnames.api}${HEALTH.apiReady}`,
          `${config.hostnames.api}${HEALTH.workerHeartbeat}`,
          `${config.hostnames.web}${HEALTH.web}`,
          `${config.hostnames.links}${HEALTH.links}`,
          `${config.hostnames.tenant}${HEALTH.tenant}`,
        ].sort(),
      );
      const alarms = resourcesOf(templates.edge, 'AWS::CloudWatch::Alarm');
      for (const [checkId] of checks) {
        const [, alarm] = only(
          alarms.filter(([, a]) =>
            JSON.stringify(a.Properties?.Dimensions ?? []).includes(
              `{"Fn::GetAtt":["${checkId}","HealthCheckId"]}`,
            ),
          ),
          `alarm for ${checkId}`,
        );
        expect(alarm.Properties).toMatchObject({
          MetricName: 'HealthCheckStatus',
          Namespace: 'AWS/Route53',
          ComparisonOperator: 'LessThanThreshold',
          Threshold: 1,
          TreatMissingData: 'breaching',
        });
        expect(JSON.stringify(alarm.Properties?.AlarmActions)).toContain('Alerts');
      }
    },
  );

  it('the dashboard shows availability over 30 days, latency, 5xx, queue age, the database and deployments', () => {
    const { templates } = synth(production);
    const [, dashboard] = only(resourcesOf(templates.edge, 'AWS::CloudWatch::Dashboard'));
    const body = JSON.stringify(dashboard.Properties?.DashboardBody);
    for (const expected of [
      'Availability, last 30 days',
      'OriginLatency',
      '5xxErrorRate',
      'QueueMaxAgeSeconds',
      'CPUUtilization',
      'FreeStorageSpace',
      'TriggeredRules',
    ]) {
      expect(body).toContain(expected);
    }
  });
});

describe('M12 plan 4.3 load balancer health checks allow a slow cold start', () => {
  it('waits 10 s for an answer and gives a new task two minutes before checks count', () => {
    const { templates } = synth(production);
    const groups = resourcesOf(templates.app, 'AWS::ElasticLoadBalancingV2::TargetGroup');
    expect(groups).toHaveLength(3);
    for (const [, group] of groups) {
      expect(group.Properties).toMatchObject({
        HealthCheckTimeoutSeconds: 10,
        HealthCheckIntervalSeconds: 20,
      });
    }
    for (const service of ['api', 'web', 'links']) {
      templates.app.hasResourceProperties('AWS::ECS::Service', {
        ServiceName: service,
        HealthCheckGracePeriodSeconds: 120,
      });
    }
  });
});

describe('M12 decision 13 rotating the origin header: three deploys, no gap', () => {
  const sentBy = (config: EnvironmentConfig) => {
    const { templates } = synth(config);
    const versions = new Set<string>();
    for (const [, distribution] of resourcesOf(templates.edge, 'AWS::CloudFront::Distribution')) {
      for (const match of JSON.stringify(distribution).matchAll(/origin-verify-v(\d+)/g))
        versions.add(match[1]!);
    }
    return [...versions];
  };
  const acceptedBy = (config: EnvironmentConfig) => {
    const { templates } = synth(config);
    const versions = new Set<string>();
    for (const [, rule] of resourcesOf(
      templates.app,
      'AWS::ElasticLoadBalancingV2::ListenerRule',
    )) {
      for (const match of JSON.stringify(rule).matchAll(/origin-verify-v(\d+)/g))
        versions.add(match[1]!);
    }
    return [...versions].sort();
  };
  const secretsIn = (config: EnvironmentConfig) =>
    resourcesOf(synth(config).templates.edge, 'AWS::SecretsManager::Secret')
      .map(([, s]) => s.Properties?.Name as string)
      .filter((name) => name.includes('origin-verify'))
      .sort();
  const step = (sent: number, accepted: number[]): EnvironmentConfig => ({
    ...production,
    originVerify: { sent, accepted },
  });

  it('steady: CloudFront sends version 1 and the load balancer accepts only it', () => {
    expect(sentBy(production)).toEqual(['1']);
    expect(acceptedBy(production)).toEqual(['1']);
    expect(secretsIn(production)).toEqual(['/production/rent/edge/origin-verify-v1']);
  });

  it('step 1: version 2 is created, and the load balancer accepts both before CloudFront changes', () => {
    const config = step(1, [1, 2]);
    expect(secretsIn(config)).toEqual([
      '/production/rent/edge/origin-verify-v1',
      '/production/rent/edge/origin-verify-v2',
    ]);
    expect(sentBy(config)).toEqual(['1']);
    expect(acceptedBy(config)).toEqual(['1', '2']);
  });

  it('step 2: CloudFront sends version 2 while both are still accepted', () => {
    const config = step(2, [1, 2]);
    expect(sentBy(config)).toEqual(['2']);
    expect(acceptedBy(config)).toEqual(['1', '2']);
  });

  it('step 3: the load balancer drops version 1; its secret is kept, unused, never renamed', () => {
    const config = step(2, [2]);
    expect(sentBy(config)).toEqual(['2']);
    expect(acceptedBy(config)).toEqual(['2']);
    expect(secretsIn(config)).toEqual(['/production/rent/edge/origin-verify-v2']);
    for (const [, secret] of resourcesOf(
      synth(config).templates.edge,
      'AWS::SecretsManager::Secret',
    )) {
      expect(secret.DeletionPolicy).toBe('Retain');
    }
  });

  it('each step changes the template it needs, so CloudFormation reads the secrets again', () => {
    const appRule = (config: EnvironmentConfig) =>
      JSON.stringify(
        resourcesOf(synth(config).templates.app, 'AWS::ElasticLoadBalancingV2::ListenerRule'),
      );
    const edge = (config: EnvironmentConfig) =>
      JSON.stringify(resourcesOf(synth(config).templates.edge, 'AWS::CloudFront::Distribution'));
    // Step 1 changes the App stack's rules; step 2 only the Edge stack's distributions; step 3 the rules.
    expect(appRule(step(1, [1, 2]))).not.toBe(appRule(production));
    expect(edge(step(2, [1, 2]))).not.toBe(edge(step(1, [1, 2])));
    expect(appRule(step(2, [1, 2]))).toBe(appRule(step(1, [1, 2])));
    expect(appRule(step(2, [2]))).not.toBe(appRule(step(2, [1, 2])));
  });

  it('refuses a configuration where CloudFront would send a version the load balancer refuses', () => {
    expect(() => synth(step(2, [1]))).toThrow(/must include the version CloudFront sends/);
    expect(() => synth(step(3, [1, 2, 3]))).toThrow(/one version, or two during a rotation/);
  });
});

describe('M12 review M4 and M5: no token reaches a log or a WAF sample', () => {
  it.each([production, staging])(
    '$name: the dynamic sites log no path and no query; the tenant site no query',
    (config) => {
      const { templates } = synth(config);
      const deliveries = resourcesOf(templates.edge, 'AWS::Logs::Delivery');
      expect(deliveries).toHaveLength(4);
      for (const [id, delivery] of deliveries) {
        const fields = delivery.Properties?.RecordFields as string[];
        expect(fields, id).not.toContain('cs-uri-query');
        expect(fields, id).not.toContain('cs(Referer)');
        expect(fields, id).not.toContain('cs(Cookie)');
        // Only the delivery of the static site served from S3 keeps the path.
        const staticSite = /CdnLogDelivery-?tenant/i.test(id);
        expect(fields.includes('cs-uri-stem'), id).toBe(staticSite);
      }
    },
  );

  it.each([production, staging])('$name: WAF keeps metrics but no sampled requests', (config) => {
    const [, acl] = only(resourcesOf(synth(config).templates.edge, 'AWS::WAFv2::WebACL'));
    const text = JSON.stringify(acl);
    expect(text).toContain('"CloudWatchMetricsEnabled":true');
    expect(text).not.toContain('"SampledRequestsEnabled":true');
    expect(text).toContain('"SampledRequestsEnabled":false');
  });
});
