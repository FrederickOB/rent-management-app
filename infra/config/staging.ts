import { M12B_DOMAIN, PLACEHOLDER_PREFIX_LIST } from './placeholders';
import type { EnvironmentConfig } from './types';

/**
 * Staging: a deployed copy of the local stack (decision 10), with the Accra demo dataset and the
 * fake providers, so the e2e suite, the drills and the load test run on real AWS.
 *
 * M12b fills every value marked M12b (`pnpm --filter @rent/infra placeholders`
 * lists what is left). The region is ADR-009's default until the latency test decides it.
 */
export const staging: EnvironmentConfig = {
  name: 'staging',
  account: '111111111111', // M12b: the staging account
  region: 'eu-west-1', // M12b: ADR-009's latency test
  backupRegion: 'eu-west-2',
  zoneName: `staging.${M12B_DOMAIN}`,
  hostnames: {
    web: `app.staging.${M12B_DOMAIN}`,
    links: `pay.staging.${M12B_DOMAIN}`,
    tenant: `my.staging.${M12B_DOMAIN}`,
    api: `api.staging.${M12B_DOMAIN}`,
  },
  delegations: [],
  network: { vpcCidr: '10.20.0.0/16' },
  cloudFrontOriginPrefixListId: PLACEHOLDER_PREFIX_LIST, // M12b
  database: {
    // The major version only: RDS applies minor versions itself (autoMinorVersionUpgrade).
    engineVersion: '18',
    engineMajorVersion: '18',
    instanceType: 't4g.small',
    multiAz: false,
    allocatedStorageGiB: 20,
    maxAllocatedStorageGiB: 100,
    backupRetentionDays: 7,
    deletionProtection: false,
    performanceInsights: false,
    replicateBackups: false,
    backupWindow: '02:00-03:00',
    maintenanceWindow: 'sun:03:30-sun:04:30',
    connectionsAlarmThreshold: 180,
    appPasswordRotationDays: 30,
  },
  services: {
    api: { cpu: 512, memoryMiB: 1024, desiredCount: 1 },
    web: { cpu: 512, memoryMiB: 1024, desiredCount: 1 },
    links: { cpu: 256, memoryMiB: 512, desiredCount: 1 },
    worker: {
      cpu: 1024,
      memoryMiB: 2048,
      desiredCount: 1,
      minCount: 1,
      maxCount: 2,
      scaleOutAfterSeconds: 300,
    },
    clamd: { cpu: 1024, memoryMiB: 3072, desiredCount: 1 },
    migration: { cpu: 512, memoryMiB: 1024 },
  },
  localStackServices: {
    fakeProviders: { cpu: 256, memoryMiB: 512, desiredCount: 1 },
    mailpit: { cpu: 256, memoryMiB: 512, desiredCount: 1 },
  },
  e2eTestControls: true,
  providers: { paystack: false, meta: false, hubtel: false, postmark: false, expo: false },
  appSettings: {
    mailFrom: `Rent Platform (staging) <no-reply@staging.${M12B_DOMAIN}>`,
    opsAlertEmail: `ops@${M12B_DOMAIN}`, // M12b
    paymentsCustomerEmailDomain: null,
    emailInboundDomain: null,
    metaSharedPhoneNumberId: null,
    hubtelSenderId: null,
  },
  waf: {
    mode: 'count',
    signInPer5Minutes: 300,
    oneTimeCodesPer5Minutes: 300,
    linksPagesPer5Minutes: 2000,
  },
  logRetentionDays: 30,
  evidence: {
    // data_retention.financial_and_notices: 6 years, UNVERIFIED (Act 915 s.27; counsel to confirm).
    defaultRetentionYears: 6,
    breakGlassRoleNames: ['rent-break-glass'],
  },
  dataProtectionExportDays: 7,
  alerting: {
    emails: [`on-call@${M12B_DOMAIN}`], // M12b: the founder's on-call list
    smsNumbers: [], // M12b: the founder's on-call phones
  },
  github: { owner: 'FrederickOB', repository: 'rent-management-app', environment: 'staging' },
  forcedRedeployCron: 'cron(0 3 ? * SUN *)',
  // Rotation: docs/runbooks/secrets-and-keys.md (three deploys; see the type's comment).
  originVerify: { sent: 1, accepted: [1] },
  // Identity secret rotations (docs/runbooks/secrets-and-keys.md); empty between rotations.
  rotationVariables: [],
  // A regional restore only (docs/runbooks/backup-restore.md).
  fieldEncryptionKeyArn: null,
  // Product setting: staging holds only demo data.
  cloudTrailRetentionDays: 90,
};
