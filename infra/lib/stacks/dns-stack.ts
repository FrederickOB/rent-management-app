import { CfnOutput, Duration, Fn, Stack, type StackProps } from 'aws-cdk-lib';
import * as route53 from 'aws-cdk-lib/aws-route53';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config';

export interface DnsStackProps extends StackProps {
  readonly config: EnvironmentConfig;
}

/**
 * The environment's public DNS zone, in its own stack so it exists before anything that needs
 * its records: M12b deploys it first, then delegates the domain to its name servers, and only
 * then deploys the certificates, which validate through it (docs/runbooks/aws-setup.md).
 */
export class DnsStack extends Stack {
  readonly zone: route53.PublicHostedZone;

  constructor(scope: Construct, id: string, props: DnsStackProps) {
    super(scope, id, props);
    const { config } = props;

    this.zone = new route53.PublicHostedZone(this, 'Zone', {
      zoneName: config.zoneName,
      comment: `Rent platform ${config.name}`,
    });

    // Only Amazon's certificate authority may issue certificates for this zone.
    new route53.CaaAmazonRecord(this, 'CaaAmazon', { zone: this.zone });

    // Production delegates `staging.<domain>` to the staging account's zone (M12b fills it).
    for (const delegation of config.delegations) {
      new route53.NsRecord(this, `Delegate-${delegation.name}`, {
        zone: this.zone,
        recordName: delegation.name,
        values: [...delegation.nameServers],
        ttl: Duration.days(2),
      });
    }

    new CfnOutput(this, 'NameServers', {
      description: 'Give these to the registrar (or the parent zone) to delegate the domain',
      value: Fn.join(', ', this.zone.hostedZoneNameServers ?? []),
    });
    new CfnOutput(this, 'HostedZoneId', { value: this.zone.hostedZoneId });
  }
}
