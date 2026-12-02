import { describe, expect, it } from 'vitest';
import type { EnvironmentConfig } from '../config';
import { production } from '../config/production';
import { staging } from '../config/staging';
import { allTemplates, familyOf, only, synth, taskDefinitions } from './synth';

type LoadProcessConfig = (env: Record<string, string | undefined>) => Record<string, unknown>;

/**
 * The server's own configuration loader, imported from its source file (not the package entry,
 * which would bring NestJS along), so this test fails the moment the infrastructure and the
 * server disagree on a name, a format or a rule.
 */
async function serverConfig(): Promise<LoadProcessConfig> {
  const path = new URL('../../packages/server/src/core/config.ts', import.meta.url).href;
  const module = (await import(/* @vite-ignore */ path)) as {
    loadProcessConfig: LoadProcessConfig;
  };
  return module.loadProcessConfig;
}

/** What ECS would hand the container: plain settings, and a distinct value per secret. */
function environmentOf(
  config: EnvironmentConfig,
  process: 'api' | 'worker',
): Record<string, string> {
  const task = only(
    taskDefinitions(allTemplates(synth(config))).filter(
      (t) => t.family === familyOf(config, process),
    ),
  );
  const container = only(task.containers);
  // Values CloudFormation fills in at deploy time, as AWS would.
  const deployTime: Record<string, string> = {
    DATABASE_HOST: `rent-${config.name}.abcdefghij12.${config.region}.rds.amazonaws.com`,
    DATABASE_PORT: '5432',
    S3_BUCKET_FILES: `rent-${config.name}-files-${config.account}-${config.region}`,
    S3_BUCKET_EVIDENCE: `rent-${config.name}-evidence-${config.account}-${config.region}`,
    KMS_KEY_ID: `arn:aws:kms:${config.region}:${config.account}:key/mrk-0123456789abcdef0123456789abcdef`,
  };
  const env: Record<string, string> = {};
  for (const { Name, Value } of container.Environment ?? []) {
    env[Name] = typeof Value === 'string' ? Value : (deployTime[Name] ?? 'unresolved');
    expect(env[Name], Name).not.toBe('unresolved');
  }
  (container.Secrets ?? []).forEach(({ Name }, index) => {
    env[Name] =
      Name === 'DATABASE_USER'
        ? 'rent_app_login'
        : Name === 'BLIND_INDEX_MASTER_KEY'
          ? Buffer.alloc(32, index + 1).toString('base64')
          : `stub-${index}-${'x'.repeat(60)}`;
  });
  return env;
}

describe('M12 config contract: what the infrastructure gives the api and worker, the server accepts', () => {
  it.each([
    [production, 'api'],
    [production, 'worker'],
    [staging, 'api'],
    [staging, 'worker'],
  ] as const)('%s.name %s', async (config, process) => {
    const loadProcessConfig = await serverConfig();
    const env = environmentOf(config, process);
    const loaded = loadProcessConfig(env);
    expect(loaded.NODE_ENV).toBe('production');
    expect(loaded.DEPLOYMENT).toBe(config.name);
    expect(String(loaded.DATABASE_URL)).toContain(`@${env.DATABASE_HOST}:5432/rent`);
  });
});
