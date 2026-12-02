import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AwsSolutionsChecks } from 'cdk-nag';
import { describe, expect, it } from 'vitest';
import { environments, placeholdersIn, validateConfig, type EnvironmentConfig } from '../config';
import { production } from '../config/production';
import { staging } from '../config/staging';
import { synth } from './synth';

const LIB = fileURLToPath(new URL('../lib', import.meta.url));

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith('.ts') ? [full] : [];
  });
}

/** Production in the middle of every rotation at once: still no unacknowledged finding. */
const midRotation: EnvironmentConfig = {
  ...production,
  originVerify: { sent: 2, accepted: [1, 2] },
  rotationVariables: [
    'BETTER_AUTH_SECRETS',
    'SIGN_IN_HASH_SECRET_PREVIOUS',
    'LINK_CODE_SECRET_PREVIOUS',
  ],
};

describe("ADR-015 cdk-nag's AWS Solutions checks pass, each suppression with its reason in code", () => {
  it.each([production, staging, midRotation])('$name: no unacknowledged finding', (config) => {
    const { app } = synth(config);
    const report = new AwsSolutionsChecks().validateScope(app);
    const findings = report.violations.map(
      (v) => `${v.ruleName}: ${v.violatingResources.map((r) => r.constructPath).join(', ')}`,
    );
    expect(findings).toEqual([]);
    expect(report.success).toBe(true);
  });
});

describe('ADR-015 synth is offline: no context lookups, no region in code', () => {
  it.each([production, staging])('$name: synthesises without asking AWS for anything', (config) => {
    const { app } = synth(config);
    const assembly = app.synth();
    expect(assembly.manifest.missing ?? []).toEqual([]);
  });

  it('names no region in lib/ except us-east-1, where CloudFront requires its certificate and WAF', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(LIB)) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/\b(?:af|eu|us|ap|sa|ca|me|il|mx)-[a-z]+-\d\b/g)) {
        if (match[0] !== 'us-east-1') offenders.push(`${path.relative(LIB, file)}: ${match[0]}`);
      }
      if (/\b\d{12}\b/.test(text)) offenders.push(`${path.relative(LIB, file)}: an account id`);
    }
    expect(offenders).toEqual([]);
  });
});

describe('ADR-009 and M12 plan section 1: the environments and what M12b fills in', () => {
  it('both environments pass their own rules', () => {
    for (const config of environments) expect(() => validateConfig(config)).not.toThrow();
    expect(environments.map((e) => e.name)).toEqual(['staging', 'production']);
  });

  it('copies backups to eu-west-2 when the primary is eu-west-1, otherwise to eu-west-1 (decision 5)', () => {
    for (const config of environments) {
      expect(config.backupRegion).toBe(config.region === 'eu-west-1' ? 'eu-west-2' : 'eu-west-1');
    }
  });

  it('production refuses to be configured without Multi-AZ, 30 days of backups, two tasks or with fakes', () => {
    const broken: [string, EnvironmentConfig][] = [
      ['Multi-AZ', { ...production, database: { ...production.database, multiAz: false } }],
      ['30 days', { ...production, database: { ...production.database, backupRetentionDays: 7 } }],
      [
        'deletion protection',
        { ...production, database: { ...production.database, deletionProtection: false } },
      ],
      [
        '2 tasks',
        {
          ...production,
          services: {
            ...production.services,
            api: { ...production.services.api, desiredCount: 1 },
          },
        },
      ],
      ['local-stack', { ...production, localStackServices: staging.localStackServices }],
      ['e2e test controls', { ...production, e2eTestControls: true }],
      ['backupRegion', { ...production, backupRegion: production.region }],
      [
        'break-glass',
        { ...production, evidence: { ...production.evidence, breakGlassRoleNames: [] } },
      ],
    ];
    for (const [expected, config] of broken) {
      expect(() => validateConfig(config)).toThrow(new RegExp(expected));
    }
  });

  it('lists what M12b still has to fill in, and nothing once it is filled', () => {
    expect(placeholdersIn(production)).toEqual([
      'account',
      'zoneName and hostnames (the domain)',
      'cloudFrontOriginPrefixListId',
      'alerting.emails',
      'alerting.smsNumbers',
      "delegations (the staging zone's name servers)",
      'appSettings.opsAlertEmail',
    ]);
    const filled: EnvironmentConfig = {
      ...production,
      account: '123456789012',
      zoneName: 'rent.example',
      cloudFrontOriginPrefixListId: 'pl-4fa04526',
      alerting: { emails: ['on-call@rent.example'], smsNumbers: ['+447700900123'] },
      delegations: [{ name: 'staging', nameServers: ['ns-1.awsdns-00.org'] }],
      appSettings: { ...production.appSettings, opsAlertEmail: 'ops@rent.example' },
    };
    expect(placeholdersIn(filled)).toEqual([]);
  });

  it('evidence retention stays the unverified rules row value: 6 years, governance mode', () => {
    for (const config of environments) expect(config.evidence.defaultRetentionYears).toBe(6);
  });
});
