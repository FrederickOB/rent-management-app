/**
 * What the infrastructure and the applications agree on: process names, ports, health routes,
 * environment variable names, secrets, and the log lines turned into metrics. Every name here was
 * agreed with the agent that owns the other side (M12a); a rename on either side is a one-line
 * change here, and the tests read these constants rather than repeating the strings.
 */
import type { EnvironmentConfig, RotationVariable } from '../config';

/** The processes that run as ECS services or one-off tasks. */
export type Process =
  | 'api'
  | 'worker'
  | 'web'
  | 'links'
  | 'clamd'
  | 'migration'
  | 'db-bootstrap'
  | 'fake-providers'
  | 'mailpit';

/** Images built from this repository (apps/<app>/Dockerfile, from the repo root, linux/arm64). */
export const BUILT_IMAGES = ['api', 'worker', 'web', 'links', 'fake-providers'] as const;
export type BuiltImage = (typeof BUILT_IMAGES)[number];

/**
 * Third-party images the pipeline scans and copies into ECR, pinned by the digest of their
 * multi-platform index (review S7), so staging and production run the same bytes and nothing pulls
 * from Docker Hub at run time. The versions are the ones the local stack and CI run
 * (docker-compose.yml); the digests were read on 2026-11-19 with `docker buildx imagetools inspect`.
 */
export const MIRRORED_IMAGES = {
  clamav: {
    image: 'clamav/clamav',
    tag: '1.5.4-debian',
    digest: 'sha256:6982509b9e1415bf23cb49d0c55872fdd57fd2b92be33fa26d487da42d322076',
  },
  mailpit: {
    image: 'axllent/mailpit',
    tag: 'v1.32',
    digest: 'sha256:0790692be935ea4420d085694f7985b1f692ca6a8771ab0e0bd8ba75ac180498',
  },
} as const;
/** `image:tag@digest`, as the pipeline pulls it. */
export const mirroredReference = (image: MirroredImage): string => {
  const { image: name, tag, digest } = MIRRORED_IMAGES[image];
  return `${name}:${tag}@${digest}`;
};
export type MirroredImage = keyof typeof MIRRORED_IMAGES;

/** ECR repository names, one per image, in each environment's account. */
export const repositoryName = (image: BuiltImage | MirroredImage): string => `rent/${image}`;

/**
 * Container ports. The API listens on API_BASE_URL's port, which is 3000 when the public URL has
 * none (apps/api/src/main.ts). web and links read PORT (Next.js standalone).
 */
export const PORTS = {
  api: 3000,
  web: 3000,
  links: 3000,
  clamd: 3310,
  fakeProviders: 4010,
  mailpitSmtp: 1025,
  mailpitHttp: 8025,
} as const;

/** Health routes (M11 4.7 and decision 9). */
export const HEALTH = {
  /** Liveness, for the load balancer: the process answers. */
  apiLive: '/health/live',
  /** Readiness, for the uptime monitor: the API reaches the database. */
  apiReady: '/health/ready',
  /** The worker's heartbeat, served by the API: 503 when it is over two minutes old. */
  workerHeartbeat: '/health/worker',
  web: '/health',
  links: '/health',
  /** The tenant web build: its page. */
  tenant: '/',
} as const;

/**
 * Internal DNS (Cloud Map), the same names in both environments, so the web image (whose rewrites
 * fix API_BASE_URL at build time) is the same image in staging and production.
 */
export const INTERNAL_NAMESPACE = 'rent.internal';
export const internalHost = (service: 'api' | 'clamd' | 'fake-providers' | 'mailpit'): string =>
  `${service}.${INTERNAL_NAMESPACE}`;
export const INTERNAL_API_URL = `http://${internalHost('api')}:${PORTS.api}`;

/** The header CloudFront adds with the viewer's address and port (decision 13). */
export const CLIENT_IP_HEADER = 'cloudfront-viewer-address';

/** The database the bootstrap creates, owned by rent_owner. */
export const DATABASE_NAME = 'rent';

/**
 * The PostgreSQL login roles (agreed with the backend lead, M12a). `rent_app` itself is a NOLOGIN
 * group role with every grant; the services log in as one of two members, alternated by Secrets
 * Manager's multi-user rotation. The bootstrap creates both, so rotation only changes passwords.
 */
export const DB_ROLES = {
  master: 'rent_master',
  owner: 'rent_owner',
  appLogin: 'rent_app_login',
} as const;

/**
 * Characters left out of generated passwords: everything but letters, digits and `-._~`, so a
 * password never needs escaping in a URL or a shell. The rotation function uses the same set.
 */
export const PASSWORD_EXCLUDED_CHARACTERS = ' !"#$%&\'()*+,/:;<=>?@[\\]^`{|}';

/**
 * The one-off commands, run in the api image (confirmed by the images agent, M12a; recorded at the
 * end of apps/api/Dockerfile). The image has no pnpm, so each runs what `pnpm db:migrate` and
 * `pnpm --filter @rent/db bootstrap:rds` run, with the api's tsx and each package's own tsconfig.
 */
const TSX = '/app/apps/api/node_modules/.bin/tsx';
export const COMMANDS = {
  /** Drizzle migrations, then pg-boss's schema, as `pnpm db:migrate` does locally. */
  migration: {
    command: [
      '/bin/sh',
      '-c',
      `cd /app/packages/db && ${TSX} src/cli/migrate.ts && cd /app/packages/server && ${TSX} scripts/jobs-migrate.ts`,
    ],
  },
  /** Creates the roles and the database on a new RDS instance; safe to re-run (backend lead). */
  dbBootstrap: {
    command: [TSX, 'src/cli/bootstrap-rds.ts'],
    workingDirectory: '/app/packages/db',
  },
} as const satisfies Record<string, { command: readonly string[]; workingDirectory?: string }>;

/**
 * Read-only root filesystems (M12 plan 4.3). Only images whose owner has run them read-only and
 * named every path they write get one (the images agent ran api, worker, web and links that way,
 * M12a; the migration and bootstrap run the api image). Each path listed gets an empty task-local
 * volume, which hides anything the image ships there, so a third-party image is never given one
 * on a guess (review M2: clamav's entrypoint edits /etc/clamav/clamd.conf, and an empty volume at
 * /var/lib/clamav would hide its bundled signatures).
 */
export const READ_ONLY_ROOT: Readonly<Partial<Record<Process, readonly string[]>>> = {
  api: ['/tmp'],
  worker: ['/tmp'],
  web: ['/tmp'],
  links: ['/tmp'],
  migration: ['/tmp'],
  'db-bootstrap': ['/tmp'],
};

/** Why a process keeps a writable root filesystem (each is a third-party or unhardened image). */
export const WRITABLE_ROOT_REASONS: Readonly<Partial<Record<Process, string>>> = {
  clamd:
    "The official image's entrypoint writes clamd.conf and freshclam updates the bundled signatures in place; it runs as its own clamav user.",
  'fake-providers':
    'Staging only, fake data; the development image was never run read-only (images agent, M12a).',
  mailpit: 'Staging only, fake data; a third-party image never run read-only here.',
};

/**
 * The images that run as an unprivileged user with nothing to set up as root, so every Linux
 * capability is dropped (as docker-compose.images.yml does). The others start as root and drop
 * privileges themselves.
 */
export const DROP_ALL_CAPABILITIES: ReadonlySet<Process> = new Set<Process>([
  'api',
  'worker',
  'web',
  'links',
  'migration',
  'db-bootstrap',
]);

/**
 * Log lines the infrastructure turns into CloudWatch metrics with metric filters (agreed with the
 * backend lead; the worker and the alert port write them as one JSON line each, no message text).
 */
export const LOG_METRICS = {
  /** `ops.queue-age`, every minute: the oldest waiting job's age over all queues, and payments. */
  queueAge: {
    message: 'ops.queue_age',
    allQueuesField: 'queueMaxAgeSeconds',
    paymentsField: 'paymentsQueueMaxAgeSeconds',
  },
  /** Every ops alert the apps raise (reconciliation, ledger checks, audit chains, queues). */
  opsAlert: { message: 'ops.alert', severityField: 'alertSeverity', codeField: 'alertCode' },
} as const;

/** The CloudWatch namespace of this environment's own metrics. */
export const metricNamespace = (config: EnvironmentConfig): string => `Rent/${config.name}`;

/** Who may receive a secret: each task definition lists only what that process reads. */
type Consumer = 'api' | 'worker' | 'links' | 'fake-providers';

/**
 * Application secrets, one per value, under `/<env>/rent/<name>` (M12 plan 4.5).
 * - `generated`: CloudFormation generates the value once (letters and digits) and never changes it;
 * - `manual`: a person puts the provider's value in (docs/runbooks/secrets-and-keys.md) before the
 *   provider is switched on in config; until then no task receives it.
 */
export interface AppSecret {
  readonly name: string;
  readonly env: string;
  readonly consumers: readonly Consumer[];
  readonly source:
    { readonly kind: 'generated'; readonly length: number } | { readonly kind: 'manual' };
  /** Whether this environment has the secret at all. */
  readonly when: (config: EnvironmentConfig) => boolean;
  /** The env var the fake providers read the same value from (staging), if any. */
  readonly fakeEnv?: string;
  /**
   * A regional restore can simply generate a new value (review S11): nothing stored depends on
   * it and no provider holds a copy. Every other secret is replicated to the backup region.
   */
  readonly regenerable?: true;
}

const always = (): boolean => true;
const stagingFakes = (config: EnvironmentConfig): boolean => config.localStackServices !== null;

export const APP_SECRETS: readonly AppSecret[] = [
  // M11 A11: BETTER_AUTH_SECRET split per purpose (the identity agent, M12a). Each is its own
  // random value; production refuses to start without them. The rotation-only variables
  // (BETTER_AUTH_SECRETS, SIGN_IN_HASH_SECRET_PREVIOUS, LINK_CODE_SECRET_PREVIOUS) are injected
  // from hand-made secrets when config lists them (`rotationVariables`; task-environment.ts).
  ...(
    [
      ['better-auth-secret', 'BETTER_AUTH_SECRET'],
      ['sign-in-hash-secret', 'SIGN_IN_HASH_SECRET'],
      ['link-code-secret', 'LINK_CODE_SECRET'],
      ['broadcast-preview-secret', 'BROADCAST_PREVIEW_SECRET'],
    ] as const
  ).map(([name, env]): AppSecret => ({
    name,
    env,
    consumers: ['api', 'worker'],
    source: { kind: 'generated', length: 64 },
    when: always,
    // A broadcast preview lives minutes; the other three protect stored or live values.
    ...(name === 'broadcast-preview-secret' ? { regenerable: true as const } : {}),
  })),
  {
    // The worker loads the same configuration, which refuses production without it.
    name: 'links-api-key',
    env: 'LINKS_API_KEY',
    consumers: ['api', 'worker', 'links'],
    source: { kind: 'generated', length: 48 },
    when: always,
    regenerable: true,
  },
  {
    // 43 letters and digits decode as base64 to exactly 32 bytes (about 256 bits), which the
    // field cipher requires. Never rotated without a re-index (docs/runbooks/secrets-and-keys.md).
    name: 'blind-index-key',
    env: 'BLIND_INDEX_MASTER_KEY',
    consumers: ['api', 'worker'],
    source: { kind: 'generated', length: 43 },
    when: always,
  },
  {
    name: 'meta-verify-token',
    env: 'META_VERIFY_TOKEN',
    consumers: ['api'],
    source: { kind: 'generated', length: 32 },
    when: always,
  },
  {
    // Meta issues the app secret in production. In staging the fake WhatsApp signs with it.
    name: 'meta-app-secret',
    env: 'META_APP_SECRET',
    consumers: ['api', 'worker', 'fake-providers'],
    source: { kind: 'generated', length: 32 },
    when: stagingFakes,
    fakeEnv: 'FAKE_WHATSAPP_APP_SECRET',
  },
  {
    name: 'meta-app-secret',
    env: 'META_APP_SECRET',
    consumers: ['api', 'worker'],
    source: { kind: 'manual' },
    when: (config) => config.localStackServices === null && config.providers.meta,
  },
  ...(
    [
      ['sms-status-webhook-secret', 'SMS_STATUS_WEBHOOK_SECRET'],
      ['sms-inbound-webhook-secret', 'SMS_INBOUND_WEBHOOK_SECRET'],
      ['email-inbound-webhook-secret', 'EMAIL_INBOUND_WEBHOOK_SECRET'],
      ['email-events-webhook-secret', 'EMAIL_EVENTS_WEBHOOK_SECRET'],
    ] as const
  ).map(([name, env]): AppSecret => ({
    name,
    env,
    consumers: ['api', 'worker', 'fake-providers'],
    source: { kind: 'generated', length: 32 },
    when: always,
  })),
  {
    // The fake payment provider's key: the API calls the fake with it and checks its webhooks.
    name: 'fake-payments-secret-key',
    env: 'FAKE_PAYMENTS_SECRET_KEY',
    consumers: ['api', 'worker', 'fake-providers'],
    source: { kind: 'generated', length: 32 },
    when: stagingFakes,
    regenerable: true,
  },
  {
    name: 'paystack-secret-key',
    env: 'PAYSTACK_SECRET_KEY',
    consumers: ['api', 'worker'],
    source: { kind: 'manual' },
    when: (config) => config.providers.paystack,
  },
  {
    name: 'meta-access-token',
    env: 'META_ACCESS_TOKEN',
    consumers: ['api', 'worker'],
    source: { kind: 'manual' },
    when: (config) => config.providers.meta,
  },
  {
    name: 'hubtel-client-id',
    env: 'HUBTEL_CLIENT_ID',
    consumers: ['api', 'worker'],
    source: { kind: 'manual' },
    when: (config) => config.providers.hubtel,
  },
  {
    name: 'hubtel-client-secret',
    env: 'HUBTEL_CLIENT_SECRET',
    consumers: ['api', 'worker'],
    source: { kind: 'manual' },
    when: (config) => config.providers.hubtel,
  },
  {
    name: 'postmark-server-token',
    env: 'POSTMARK_SERVER_TOKEN',
    consumers: ['api', 'worker'],
    source: { kind: 'manual' },
    when: (config) => config.providers.postmark,
  },
  {
    name: 'expo-access-token',
    env: 'EXPO_ACCESS_TOKEN',
    consumers: ['api', 'worker'],
    source: { kind: 'manual' },
    when: (config) => config.providers.expo,
  },
];

/** The secrets an environment's tasks receive. */
export const appSecretsOf = (config: EnvironmentConfig): AppSecret[] =>
  APP_SECRETS.filter((secret) => secret.when(config));

/**
 * The secrets an environment holds: those its tasks receive, plus every provider secret, created
 * with a placeholder so a person can put the real value in before the provider is switched on.
 */
export function secretsToCreate(config: EnvironmentConfig): AppSecret[] {
  const out = new Map<string, AppSecret>();
  for (const secret of appSecretsOf(config)) out.set(secret.name, secret);
  for (const secret of APP_SECRETS) {
    if (secret.source.kind === 'manual' && !out.has(secret.name)) out.set(secret.name, secret);
  }
  return [...out.values()];
}

/** A secret's name in Secrets Manager. */
export const secretName = (config: EnvironmentConfig, name: string): string =>
  `/${config.name}/rent/${name}`;

/** Where a rotation variable's value waits, created by hand: `/<env>/rent/<kebab-case name>`. */
export const rotationSecretName = (config: EnvironmentConfig, variable: RotationVariable): string =>
  secretName(config, variable.toLowerCase().replaceAll('_', '-'));

/**
 * Env vars a production task must never carry, whatever else changes (decision 10; M12 plan
 * section 6). The API refuses most of them too; this is the infrastructure's half of the check.
 */
export const NEVER_IN_PRODUCTION = [
  'FAKE_PROVIDERS_URL',
  'FAKE_PAYMENTS_SECRET_KEY',
  'E2E_TEST_CONTROLS',
  'E2E_DATABASE_OWNER_URL',
  'AUTH_RATE_LIMITS',
  'LOCAL_KMS_MASTER_KEY',
  'S3_ENDPOINT',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;
