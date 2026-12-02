import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { type EnvironmentConfig, ROTATION_VARIABLES } from '../config';
import { production } from '../config/production';
import { staging } from '../config/staging';
import {
  APP_SECRETS,
  CLIENT_IP_HEADER,
  DROP_ALL_CAPABILITIES,
  type Process,
  READ_ONLY_ROOT,
  WRITABLE_ROOT_REASONS,
  INTERNAL_API_URL,
  NEVER_IN_PRODUCTION,
} from '../lib/app-contract';
import {
  allTemplates,
  type ContainerDefinition,
  envOf,
  familyOf,
  only,
  resourcesOf,
  synth,
  taskDefinitions,
  TEST_IMAGE_TAG,
} from './synth';

/** Names that must only ever arrive as Secrets Manager references. */
const SECRET_NAMES = new Set([
  ...APP_SECRETS.map((s) => s.env),
  ...APP_SECRETS.flatMap((s) => (s.fakeEnv ? [s.fakeEnv] : [])),
  'DATABASE_URL',
  'DATABASE_OWNER_URL',
  'DATABASE_PASSWORD',
  'DATABASE_OWNER_PASSWORD',
  'DATABASE_MASTER_PASSWORD',
  'DATABASE_APP_LOGIN_PASSWORD',
  'LOCAL_KMS_MASTER_KEY',
  'S3_SECRET_ACCESS_KEY',
]);
const LOOKS_SECRET = /SECRET|PASSWORD|TOKEN|API_KEY|MASTER_KEY|PRIVATE/;

function containerOf(config: typeof production, process: string): ContainerDefinition {
  const all = taskDefinitions(allTemplates(synth(config)));
  const task = only(
    all.filter((t) => t.family === familyOf(config, process)),
    process,
  );
  return only(task.containers, `${process} container`);
}

describe.each([production, staging])(
  'M12 plan 4.5 no plain-text secret in any task definition ($name)',
  (config) => {
    const tasks = taskDefinitions(allTemplates(synth(config)));

    it('every secret reaches a task as a Secrets Manager reference, never as a plain value', () => {
      expect(tasks.length).toBeGreaterThanOrEqual(7);
      for (const task of tasks) {
        for (const container of task.containers) {
          for (const { Name, Value } of container.Environment ?? []) {
            expect(SECRET_NAMES.has(Name), `${task.family} ${Name}`).toBe(false);
            expect(LOOKS_SECRET.test(Name), `${task.family} ${Name}`).toBe(false);
            // Not even a deploy-time reference, which would put the value in the task definition.
            expect(JSON.stringify(Value)).not.toContain('resolve:secretsmanager');
          }
          for (const secret of container.Secrets ?? []) {
            expect(JSON.stringify(secret.ValueFrom)).toMatch(/Secret|secret/);
          }
        }
      }
    });

    it('each task receives only its own secrets', () => {
      const secretsOf = (process: string) =>
        new Set((containerOf(config, process).Secrets ?? []).map((s) => s.Name));
      expect([...secretsOf('web')]).toEqual([]);
      expect([...secretsOf('links')]).toEqual(['LINKS_API_KEY']);
      expect([...secretsOf('clamd')]).toEqual([]);
      expect(secretsOf('api')).toContain('DATABASE_PASSWORD');
      expect(secretsOf('worker')).toContain('BLIND_INDEX_MASTER_KEY');
      // Decision 6: only the migration task gets rent_owner, and it gets nothing else.
      expect([...secretsOf('migration')].sort()).toEqual([
        'DATABASE_OWNER_PASSWORD',
        'DATABASE_OWNER_USER',
      ]);
      for (const process of ['api', 'worker', 'web', 'links', 'clamd']) {
        for (const name of secretsOf(process)) {
          expect(name.startsWith('DATABASE_OWNER') || name.startsWith('DATABASE_MASTER')).toBe(
            false,
          );
        }
      }
    });

    it('every container is arm64; a read-only root only where its image owner confirmed every writable path', () => {
      for (const task of tasks) {
        expect(task.props.RuntimePlatform).toEqual({
          CpuArchitecture: 'ARM64',
          OperatingSystemFamily: 'LINUX',
        });
        const process = task.family.replace(`rent-${config.name}-`, '') as Process;
        const confirmed = READ_ONLY_ROOT[process];
        const container = only(task.containers) as ContainerDefinition & {
          MountPoints?: { ContainerPath: string }[];
          LinuxParameters?: { Capabilities?: { Drop?: string[] } };
        };
        const mounts = (container.MountPoints ?? []).map((m) => m.ContainerPath);
        if (confirmed) {
          expect(container.ReadonlyRootFilesystem, task.family).toBe(true);
          // An empty volume hides what the image ships at that path: only confirmed paths.
          expect(mounts, task.family).toEqual([...confirmed]);
        } else {
          // Review M2: a third-party or unhardened image keeps its root writable, with a reason,
          // and gets no empty volume over its own files (clamd's config and signatures).
          expect(WRITABLE_ROOT_REASONS[process], task.family).toBeTruthy();
          expect(container.ReadonlyRootFilesystem ?? false, task.family).toBe(false);
          expect(mounts, task.family).toEqual([]);
        }
        expect(container.LinuxParameters?.Capabilities?.Drop ?? [], task.family).toEqual(
          DROP_ALL_CAPABILITIES.has(process) ? ['ALL'] : [],
        );
      }
    });

    it('review M2: every image from outside this repository keeps a writable root', () => {
      for (const process of ['clamd', 'mailpit'] as const) {
        expect(READ_ONLY_ROOT[process]).toBeUndefined();
      }
      const clamd = only(tasks.filter((t) => t.family === familyOf(config, 'clamd')));
      expect(only(clamd.containers).ReadonlyRootFilesystem ?? false).toBe(false);
    });

    it('the services run the released image tag', () => {
      for (const process of ['api', 'worker', 'web', 'links', 'migration']) {
        expect(JSON.stringify(containerOf(config, process).Image)).toContain(`:${TEST_IMAGE_TAG}`);
      }
    });

    it('NODE_ENV=production and DEPLOYMENT name the environment on the api, worker and migration', () => {
      for (const process of ['api', 'worker', 'migration']) {
        const env = envOf(containerOf(config, process));
        expect(env.get('NODE_ENV')).toBe('production');
        expect(env.get('DEPLOYMENT')).toBe(config.name);
      }
      for (const process of ['web', 'links']) {
        expect(envOf(containerOf(config, process)).get('NODE_ENV')).toBe('production');
      }
      // The ops.queue_age metric is an info line: the worker must log at info.
      expect(envOf(containerOf(config, 'worker')).get('LOG_LEVEL')).toBe('info');
    });

    it('M12 decision 13: the api and links read the client address from CloudFront-Viewer-Address', () => {
      const api = envOf(containerOf(config, 'api'));
      expect(api.get('CLIENT_IP_HEADER')).toBe(CLIENT_IP_HEADER);
      expect(api.get('TRUSTED_PROXIES')).toBe(config.network.vpcCidr);
      expect(envOf(containerOf(config, 'links')).get('CLIENT_IP_HEADER')).toBe(CLIENT_IP_HEADER);
    });

    it('web and links reach the API inside the VPC, and send HSTS with includeSubDomains', () => {
      for (const process of ['web', 'links']) {
        const env = envOf(containerOf(config, process));
        expect(env.get('API_BASE_URL')).toBe(INTERNAL_API_URL);
        expect(env.get('HSTS_INCLUDE_SUBDOMAINS')).toBe('on');
      }
    });

    it('the api and worker use real KMS, S3 through their role, and clamd', () => {
      for (const process of ['api', 'worker']) {
        const env = envOf(containerOf(config, process));
        expect(env.get('KMS_KEY_ID')).toBeDefined();
        expect(env.get('MALWARE_SCANNER')).toBe('clamav');
        expect(env.get('CLAMAV_HOST')).toBe('clamd.rent.internal');
        expect(env.get('DATABASE_SSLMODE')).toBe('verify-full');
        for (const forbidden of ['S3_ENDPOINT', 'S3_ACCESS_KEY_ID', 'LOCAL_KMS_MASTER_KEY']) {
          expect(env.has(forbidden)).toBe(false);
        }
      }
    });
  },
);

describe('M12 plan section 6: production has no fake providers, DEPLOYMENT=production, live collection disabled and no test controls', () => {
  const synthesised = synth(production);
  const tasks = taskDefinitions(allTemplates(synthesised));

  it('deploys no fake provider and no Mailpit, and keeps no repository for them', () => {
    const families = tasks.map((t) => t.family);
    expect(families).not.toContain(familyOf(production, 'fake-providers'));
    expect(families).not.toContain(familyOf(production, 'mailpit'));
    const repositories = resourcesOf(synthesised.templates.pipeline, 'AWS::ECR::Repository').map(
      ([, r]) => r.Properties?.RepositoryName,
    );
    expect(repositories).not.toContain('rent/fake-providers');
    expect(repositories).not.toContain('rent/mailpit');
    const services = resourcesOf(synthesised.templates.app, 'AWS::ECS::Service').map(
      ([, r]) => r.Properties?.ServiceName,
    );
    expect(services.sort()).toEqual(['api', 'clamd', 'links', 'web', 'worker']);
  });

  it('no production task carries a fake, a test control, an owner URL, a local key or LIVE_RENT_COLLECTION=enabled', () => {
    for (const task of tasks) {
      for (const container of task.containers) {
        const names = [
          ...(container.Environment ?? []).map((e) => e.Name),
          ...(container.Secrets ?? []).map((s) => s.Name),
        ];
        for (const forbidden of NEVER_IN_PRODUCTION) {
          expect(names, `${task.family} carries ${forbidden}`).not.toContain(forbidden);
        }
        const env = envOf(container);
        if (env.has('DEPLOYMENT')) expect(env.get('DEPLOYMENT')).toBe('production');
        if (env.has('LIVE_RENT_COLLECTION'))
          expect(env.get('LIVE_RENT_COLLECTION')).toBe('disabled');
        expect(JSON.stringify(container)).not.toContain('enabled_by');
      }
    }
    expect(envOf(containerOf(production, 'api')).get('LIVE_RENT_COLLECTION')).toBe('disabled');
  });

  it('runs at least two tasks of each public service, with the circuit breaker rolling back', () => {
    for (const service of ['api', 'web', 'links']) {
      synthesised.templates.app.hasResourceProperties('AWS::ECS::Service', {
        ServiceName: service,
        DesiredCount: Match.anyValue(),
        DeploymentConfiguration: Match.objectLike({
          DeploymentCircuitBreaker: { Enable: true, Rollback: true },
          MinimumHealthyPercent: 100,
        }),
      });
      const [, resource] = only(
        resourcesOf(synthesised.templates.app, 'AWS::ECS::Service').filter(
          ([, r]) => r.Properties?.ServiceName === service,
        ),
      );
      expect(resource.Properties?.DesiredCount).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('M12 decision 10: staging runs the local stack: fakes, Mailpit, test controls', () => {
  it('runs the fake providers and Mailpit internally and points the api at them', () => {
    const families = taskDefinitions(allTemplates(synth(staging))).map((t) => t.family);
    expect(families).toContain(familyOf(staging, 'fake-providers'));
    expect(families).toContain(familyOf(staging, 'mailpit'));
    const api = envOf(containerOf(staging, 'api'));
    expect(api.get('FAKE_PROVIDERS_URL')).toBe('http://fake-providers.rent.internal:4010');
    expect(api.get('SMTP_URL')).toBe('smtp://mailpit.rent.internal:1025');
    expect(api.get('E2E_TEST_CONTROLS')).toBe('on');
    expect(api.get('DEPLOYMENT')).toBe('staging');
    // Live collection stays off in staging too (OQ-03).
    expect(api.get('LIVE_RENT_COLLECTION')).toBe('disabled');
  });

  it('the fakes sign their webhooks with the secrets the api checks', () => {
    const fake = containerOf(staging, 'fake-providers');
    const api = containerOf(staging, 'api');
    const ref = (c: ContainerDefinition, name: string) =>
      JSON.stringify(
        only(
          (c.Secrets ?? []).filter((s) => s.Name === name),
          name,
        ).ValueFrom,
      );
    expect(ref(fake, 'FAKE_WHATSAPP_APP_SECRET')).toBe(ref(api, 'META_APP_SECRET'));
    expect(ref(fake, 'FAKE_PAYMENTS_SECRET_KEY')).toBe(ref(api, 'FAKE_PAYMENTS_SECRET_KEY'));
    expect(ref(fake, 'SMS_INBOUND_WEBHOOK_SECRET')).toBe(ref(api, 'SMS_INBOUND_WEBHOOK_SECRET'));
    expect(envOf(fake).get('NODE_ENV')).toBe('development');
    expect(fake.Command?.join(' ')).toContain('?secret=$SMS_INBOUND_WEBHOOK_SECRET');
  });
});

describe('M12 plan 4.4 the one-off tasks run the confirmed commands', () => {
  it('the migration runs both halves of `pnpm db:migrate`; the bootstrap runs bootstrap:rds', () => {
    const tasks = taskDefinitions(allTemplates(synth(production)));
    const migration = only(tasks.filter((t) => t.family === familyOf(production, 'migration')));
    const command = only(migration.containers).Command?.join(' ') ?? '';
    expect(command).toContain('src/cli/migrate.ts');
    expect(command).toContain('scripts/jobs-migrate.ts');
    expect(command.indexOf('migrate.ts')).toBeLessThan(command.indexOf('jobs-migrate.ts'));
    const bootstrap = only(tasks.filter((t) => t.family === familyOf(production, 'db-bootstrap')));
    const container = only(bootstrap.containers) as ContainerDefinition & {
      WorkingDirectory?: string;
    };
    expect(container.Command).toEqual([
      '/app/apps/api/node_modules/.bin/tsx',
      'src/cli/bootstrap-rds.ts',
    ]);
    expect(container.WorkingDirectory).toBe('/app/packages/db');
    expect((container.Secrets ?? []).map((s) => s.Name).sort()).toEqual([
      'DATABASE_APP_LOGIN_PASSWORD',
      'DATABASE_APP_LOGIN_USER',
      'DATABASE_MASTER_PASSWORD',
      'DATABASE_MASTER_USER',
      'DATABASE_OWNER_PASSWORD',
    ]);
  });
});

describe('M12 identity rotations: rotation variables come from hand-made secrets, into api and worker only', () => {
  const secretNames = (config: EnvironmentConfig, process: string) =>
    (containerOf(config, process).Secrets ?? []).map((s) => s.Name);
  const rotating = (
    ...rotationVariables: EnvironmentConfig['rotationVariables']
  ): EnvironmentConfig => ({
    ...production,
    rotationVariables,
  });

  it('by default no task receives a rotation variable', () => {
    for (const config of [production, staging]) {
      expect(config.rotationVariables).toEqual([]);
      for (const task of taskDefinitions(allTemplates(synth(config)))) {
        for (const container of task.containers) {
          const names = [
            ...(container.Environment ?? []).map((e) => e.Name),
            ...(container.Secrets ?? []).map((s) => s.Name),
          ];
          for (const variable of ROTATION_VARIABLES) expect(names).not.toContain(variable);
        }
      }
    }
  });

  it('listing one injects exactly that one, by reference, into the api and the worker only', () => {
    const config = rotating('SIGN_IN_HASH_SECRET_PREVIOUS');
    for (const process of ['api', 'worker']) {
      const names = secretNames(config, process);
      expect(names.filter((n) => (ROTATION_VARIABLES as readonly string[]).includes(n))).toEqual([
        'SIGN_IN_HASH_SECRET_PREVIOUS',
      ]);
      const container = containerOf(config, process);
      const ref = only(
        (container.Secrets ?? []).filter((s) => s.Name === 'SIGN_IN_HASH_SECRET_PREVIOUS'),
      );
      expect(JSON.stringify(ref.ValueFrom)).toContain(
        ':secret:/production/rent/sign-in-hash-secret-previous',
      );
      expect(envOf(container).has('SIGN_IN_HASH_SECRET_PREVIOUS')).toBe(false);
    }
    for (const process of ['web', 'links', 'clamd', 'migration', 'db-bootstrap']) {
      expect(secretNames(config, process)).not.toContain('SIGN_IN_HASH_SECRET_PREVIOUS');
    }
  });

  it("each task's execution role may read exactly the listed names, and no plain value appears", () => {
    const config = rotating('BETTER_AUTH_SECRETS', 'LINK_CODE_SECRET_PREVIOUS');
    const { templates } = synth(config);
    for (const process of ['api', 'worker']) {
      const [, policy] = only(
        resourcesOf(templates.app, 'AWS::IAM::Policy').filter(([id]) =>
          id.startsWith(`Task${process}ExecutionRoleDefaultPolicy`),
        ),
      );
      const text = JSON.stringify(policy);
      expect(text).toContain(':secret:/production/rent/better-auth-secrets-??????');
      expect(text).toContain(':secret:/production/rent/link-code-secret-previous-??????');
      expect(text).not.toContain('sign-in-hash-secret-previous');
      expect(
        [...secretNames(config, process)]
          .filter((n) => n.endsWith('_PREVIOUS') || n === 'BETTER_AUTH_SECRETS')
          .sort(),
      ).toEqual(['BETTER_AUTH_SECRETS', 'LINK_CODE_SECRET_PREVIOUS']);
    }
    // No secret resource is created for them: a person makes each one, with its value, first.
    for (const template of allTemplates(synth(config))) {
      for (const [, secret] of resourcesOf(template, 'AWS::SecretsManager::Secret')) {
        expect(String(secret.Properties?.Name)).not.toMatch(/previous|better-auth-secrets/);
      }
    }
  });

  it('refuses any other name, and a name listed twice', () => {
    expect(() =>
      synth({ ...production, rotationVariables: ['BETTER_AUTH_SECRET' as never] }),
    ).toThrow(/is not a rotation variable/);
    expect(() => synth(rotating('LINK_CODE_SECRET_PREVIOUS', 'LINK_CODE_SECRET_PREVIOUS'))).toThrow(
      /names a variable twice/,
    );
  });
});
