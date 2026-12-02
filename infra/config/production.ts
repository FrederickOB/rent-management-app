import { M12B_DOMAIN, PLACEHOLDER_PREFIX_LIST } from './placeholders';
import type { EnvironmentConfig } from './types';

/**
 * Production: real data, never seeded; real providers only, each switched on once its account
 * exists; live rent collection off (OQ-03). No fake provider, Mailpit or test control is deployed
 * here, and a test asserts it.
 *
 * M12b fills every value marked M12b. The region is ADR-009's default until the latency test
 * decides it; the backup region follows decision 5.
 */
export const production: EnvironmentConfig = {
  name: 'production',
  account: '222222222222', // M12b: the production account
  region: 'eu-west-1', // M12b: ADR-009's latency test
  backupRegion: 'eu-west-2',
  zoneName: M12B_DOMAIN,
  hostnames: {
    web: `app.${M12B_DOMAIN}`,
    links: `pay.${M12B_DOMAIN}`,
    tenant: `my.${M12B_DOMAIN}`,
    api: `api.${M12B_DOMAIN}`,
  },
  // M12b: the staging zone's four name servers, once the staging DNS stack exists.
  delegations: [],
  network: { vpcCidr: '10.10.0.0/16' },
  cloudFrontOriginPrefixListId: PLACEHOLDER_PREFIX_LIST, // M12b
  database: {
    // The major version only: RDS applies minor versions itself (autoMinorVersionUpgrade).
    engineVersion: '18',
    engineMajorVersion: '18',
    instanceType: 't4g.medium',
    multiAz: true,
    allocatedStorageGiB: 50,
    maxAllocatedStorageGiB: 500,
    backupRetentionDays: 30,
    deletionProtection: true,
    performanceInsights: true,
    replicateBackups: true,
    backupWindow: '02:00-03:00',
    maintenanceWindow: 'sun:03:30-sun:04:30',
    connectionsAlarmThreshold: 360,
    appPasswordRotationDays: 30,
  },
  services: {
    api: { cpu: 1024, memoryMiB: 2048, desiredCount: 2 },
    web: { cpu: 512, memoryMiB: 1024, desiredCount: 2 },
    links: { cpu: 512, memoryMiB: 1024, desiredCount: 2 },
    worker: {
      cpu: 1024,
      memoryMiB: 2048,
      desiredCount: 1,
      minCount: 1,
      maxCount: 4,
      scaleOutAfterSeconds: 300,
    },
    clamd: { cpu: 1024, memoryMiB: 3072, desiredCount: 1 },
    migration: { cpu: 512, memoryMiB: 1024 },
  },
  localStackServices: null,
  e2eTestControls: false,
  providers: { paystack: false, meta: false, hubtel: false, postmark: false, expo: false },
  appSettings: {
    mailFrom: `Rent Platform <no-reply@${M12B_DOMAIN}>`,
    opsAlertEmail: `ops@${M12B_DOMAIN}`, // M12b
    paymentsCustomerEmailDomain: null,
    emailInboundDomain: null,
    metaSharedPhoneNumberId: null,
    hubtelSenderId: null,
  },
  waf: {
    // Decision 12: count for the first two weeks, then `block`, after reviewing what was counted.
    mode: 'count',
    signInPer5Minutes: 300,
    oneTimeCodesPer5Minutes: 300,
    linksPagesPer5Minutes: 2000,
  },
  logRetentionDays: 90,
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
  github: { owner: 'FrederickOB', repository: 'rent-management-app', environment: 'production' },
  forcedRedeployCron: 'cron(0 3 ? * SUN *)',
  // Rotation: docs/runbooks/secrets-and-keys.md (three deploys; see the type's comment).
  originVerify: { sent: 1, accepted: [1] },
  // Identity secret rotations (docs/runbooks/secrets-and-keys.md); empty between rotations.
  rotationVariables: [],
  // A regional restore only (docs/runbooks/backup-restore.md).
  fieldEncryptionKeyArn: null,
  // Product setting: about 13 months, so a full year can be reviewed.
  cloudTrailRetentionDays: 400,
};
