/**
 * Everything that differs between staging and production, and everything M12b fills in once the
 * AWS accounts, the domain and the region exist (M12 plan section 1). Nothing in `lib/` names a
 * region, an account or a size: they all come from here (ADR-009, ADR-015).
 */

export type EnvironmentName = 'staging' | 'production';

/**
 * Variables the api and worker read only while an identity secret rotates (the identity agent,
 * M12a; docs/runbooks/secrets-and-keys.md). Each comes from a secret a person creates first, by
 * hand, because its value depends on the current secret: `/<env>/rent/<name in kebab case>`.
 */
export const ROTATION_VARIABLES = [
  'BETTER_AUTH_SECRETS',
  'SIGN_IN_HASH_SECRET_PREVIOUS',
  'LINK_CODE_SECRET_PREVIOUS',
] as const;
export type RotationVariable = (typeof ROTATION_VARIABLES)[number];

/** CPU units and memory (MiB) of one Fargate task, and how many run. */
export interface ServiceSize {
  readonly cpu: number;
  readonly memoryMiB: number;
  /** Tasks running normally. Production runs at least two of each public service (decision 3). */
  readonly desiredCount: number;
}

export interface WorkerScaling extends ServiceSize {
  readonly minCount: number;
  readonly maxCount: number;
  /** Add a worker when the oldest waiting job (any queue) is older than this. */
  readonly scaleOutAfterSeconds: number;
}

/** A real provider is wired in only once its account exists and its secrets hold real values. */
export interface ProviderSwitches {
  /** PAYSTACK_SECRET_KEY. Live collection stays off whatever this says (OQ-03). */
  readonly paystack: boolean;
  /** META_ACCESS_TOKEN (WhatsApp Cloud API). */
  readonly meta: boolean;
  /** HUBTEL_CLIENT_ID and HUBTEL_CLIENT_SECRET (SMS). */
  readonly hubtel: boolean;
  /** POSTMARK_SERVER_TOKEN (email). */
  readonly postmark: boolean;
  /** EXPO_ACCESS_TOKEN (push), when the Expo project requires one. */
  readonly expo: boolean;
}

export interface EnvironmentConfig {
  readonly name: EnvironmentName;
  /** The AWS account (12 digits). M12b: from the Organization (docs/runbooks/aws-setup.md). */
  readonly account: string;
  /** The primary region, chosen by ADR-009's latency test. */
  readonly region: string;
  /**
   * The second region: database backups and bucket replicas (decision 5): eu-west-2 when the
   * primary is eu-west-1, otherwise eu-west-1.
   */
  readonly backupRegion: string;
  /** This environment's DNS zone, which this app creates in Route 53. */
  readonly zoneName: string;
  /** The four public hostnames (M12 plan 4.1), each inside `zoneName`. */
  readonly hostnames: {
    readonly web: string;
    readonly links: string;
    readonly tenant: string;
    readonly api: string;
  };
  /**
   * Name servers of child zones delegated from this one: production delegates `staging.<domain>`
   * to the staging account's zone. M12b fills it after the staging DNS stack exists.
   */
  readonly delegations: readonly {
    readonly name: string;
    readonly nameServers: readonly string[];
  }[];
  readonly network: {
    readonly vpcCidr: string;
  };
  /**
   * The id of the managed prefix list `com.amazonaws.global.cloudfront.origin-facing` in the
   * primary region (decision 13). It differs per region, and synth makes no AWS calls, so M12b
   * copies it from `aws ec2 describe-managed-prefix-lists --filters
   * Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing`.
   */
  readonly cloudFrontOriginPrefixListId: string;
  readonly database: {
    /** The RDS engine's major version, `18` where RDS offers it, else `17` (decision 6). */
    readonly engineVersion: string;
    readonly engineMajorVersion: string;
    /** For example `t4g.medium`; resized after the load test (decision 6). */
    readonly instanceType: string;
    readonly multiAz: boolean;
    readonly allocatedStorageGiB: number;
    readonly maxAllocatedStorageGiB: number;
    readonly backupRetentionDays: number;
    readonly deletionProtection: boolean;
    readonly performanceInsights: boolean;
    /** Copy automated backups to `backupRegion` (production, decision 6). */
    readonly replicateBackups: boolean;
    /** UTC, `hh:mm-hh:mm`. After the nightly audit jobs (docs/runbooks/backup-restore.md). */
    readonly backupWindow: string;
    /** UTC, `ddd:hh:mm-ddd:hh:mm`. */
    readonly maintenanceWindow: string;
    /** Alarm when connections pass this (max_connections depends on the instance size). */
    readonly connectionsAlarmThreshold: number;
    /** `rent_app` login password rotation period (days). */
    readonly appPasswordRotationDays: number;
  };
  readonly services: {
    readonly api: ServiceSize;
    readonly web: ServiceSize;
    readonly links: ServiceSize;
    readonly worker: WorkerScaling;
    readonly clamd: ServiceSize;
    readonly migration: Omit<ServiceSize, 'desiredCount'>;
  };
  /**
   * Staging runs the deployed copy of the local stack (decision 10): the fake providers and a
   * Mailpit, both internal. Production never does; a test asserts it.
   */
  readonly localStackServices: {
    readonly fakeProviders: ServiceSize;
    readonly mailpit: ServiceSize;
  } | null;
  /** The API's e2e test controls (E2E_TEST_CONTROLS). Staging only; production refuses them. */
  readonly e2eTestControls: boolean;
  readonly providers: ProviderSwitches;
  /** Settings the apps read that are not secrets. */
  readonly appSettings: {
    readonly mailFrom: string;
    readonly opsAlertEmail: string;
    /** OQ-06: a platform-owned domain for Paystack's per-tenant email. Unset until it exists. */
    readonly paymentsCustomerEmailDomain: string | null;
    readonly emailInboundDomain: string | null;
    readonly metaSharedPhoneNumberId: string | null;
    readonly hubtelSenderId: string | null;
  };
  readonly waf: {
    /**
     * `count` records matches without blocking (staging always; production for its first two
     * weeks, decision 12), `block` enforces.
     */
    readonly mode: 'count' | 'block';
    /** Requests per client address per 5 minutes. Many Ghanaian mobile users share an address. */
    readonly signInPer5Minutes: number;
    readonly oneTimeCodesPer5Minutes: number;
    readonly linksPagesPer5Minutes: number;
  };
  /** CloudWatch log retention: 90 days in production, 30 in staging (M12 plan 4.8). */
  readonly logRetentionDays: 30 | 90;
  readonly evidence: {
    /**
     * Object Lock default retention, in years. From the rules row
     * `data_retention.financial_and_notices` (6 years, status **unverified**, Act 915 s.27;
     * counsel to confirm, CLAUDE.md section 7). Governance mode, so a break-glass role can shorten
     * it once counsel answers (decision 8). Never edit this without a new verified rules row.
     */
    readonly defaultRetentionYears: number;
    /** IAM role names allowed to bypass governance retention (break-glass only). */
    readonly breakGlassRoleNames: readonly string[];
  };
  /** Days before data protection exports are deleted (M11 B6; decision 8). */
  readonly dataProtectionExportDays: number;
  readonly alerting: {
    /** On-call email addresses (M12b: from the founder). */
    readonly emails: readonly string[];
    /** On-call phones, E.164 (M12b: from the founder). */
    readonly smsNumbers: readonly string[];
  };
  readonly github: {
    readonly owner: string;
    readonly repository: string;
    /** The GitHub environment the deploy job runs in; the deploy role trusts only it and `main`. */
    readonly environment: EnvironmentName;
  };
  /** Restart api and worker this often, so no task outlives a `rent_app` login rotation. */
  readonly forcedRedeployCron: string;
  /**
   * The secret header CloudFront adds and the load balancer requires (decision 13), by version:
   * each version is its own secret, `/<env>/rent/edge/origin-verify-v<n>`, generated when it is
   * first named here. CloudFormation reads a secret only when the template around it changes, so a
   * rotation is three deploys, each a one-line change here, never two in one deploy:
   * 1. add the next version to `accepted` (the load balancer accepts both);
   * 2. set `sent` to it (CloudFront switches; both are still accepted);
   * 3. remove the old version from `accepted`.
   */
  readonly originVerify: {
    readonly sent: number;
    readonly accepted: readonly number[];
  };
  /**
   * Null normally: the Data stack creates the field-encryption key. Set only when rebuilding an
   * environment in its second region after losing the first (a regional restore): the ARN of the
   * Recovery stack's replica of the original key, so the restored data still decrypts.
   */
  readonly fieldEncryptionKeyArn: string | null;
  /**
   * Rotation variables the api and worker receive now, each from its existing secret (see
   * ROTATION_VARIABLES). Empty except during a rotation; BETTER_AUTH_SECRETS stays once added,
   * because what Better Auth encrypts afterwards records its key version.
   */
  readonly rotationVariables: readonly RotationVariable[];
  /**
   * How long the CloudTrail trail's log files are kept, in days. A product setting chosen for
   * security investigations, not a legal value.
   */
  readonly cloudTrailRetentionDays: number;
}
