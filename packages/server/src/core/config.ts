import { databaseUrlsFromEnv } from '@rent/db/urls';
import { z } from 'zod';

const minutes = (fallback: number) => z.coerce.number().int().positive().default(fallback);
/** An empty value (a secret created but not yet filled) counts as unset. */
const unsetWhenEmpty = (value: unknown) => (value === '' ? undefined : value);
/** M12 decision 7: a secret of at least 32 characters, unset when empty. */
const optionalSecret = z.preprocess(unsetWhenEmpty, z.string().min(32).optional());

/**
 * Process configuration from the environment, validated at start-up. Secrets come from the
 * secrets manager in deployed environments and from `.env` locally (CLAUDE.md section 10).
 */
const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /**
   * M12 decision 10: which deployment this is. `staging` is a deployed copy of the local stack,
   * so it lets the fake providers, the e2e test controls and the demo seed run under
   * NODE_ENV=production; `production` never does. Unset, it is `production` whenever NODE_ENV is
   * production and `local` otherwise (`deploymentOf`).
   */
  DEPLOYMENT: z.enum(['local', 'staging', 'production']).optional(),
  APP_NAME: z.string().min(1).default('Rent Platform'),
  DATABASE_URL: z.string().url(),
  API_BASE_URL: z.string().url(),
  WEB_ORIGIN: z.string().url(),
  LINKS_ORIGIN: z.string().url(),
  TENANT_WEB_ORIGIN: z.string().url(),
  TENANT_APP_SCHEME: z.string().default('rentplatform'),
  BETTER_AUTH_SECRET: z.string().min(32),
  /**
   * M12 decision 7: the auth secret split, one per purpose (docs/runbooks/secrets-and-keys.md).
   * BETTER_AUTH_SECRET is Better Auth's own: session and sign-in cookies, and the encryption of
   * authenticator secrets. BETTER_AUTH_SECRETS, Better Auth's versioned form `2:<new>,1:<old>`
   * (current first), rotates it: new values use the current version, every listed version still
   * reads, and BETTER_AUTH_SECRET then reads only what predates versioning.
   */
  BETTER_AUTH_SECRETS: z.preprocess(unsetWhenEmpty, z.string().min(1).optional()),
  /** Sign-in codes, backup codes, sign-in limit keys and the sign-in audit's address hash. */
  SIGN_IN_HASH_SECRET: optionalSecret,
  /** The previous SIGN_IN_HASH_SECRET during a rotation: codes and backup codes made with it still match. */
  SIGN_IN_HASH_SECRET_PREVIOUS: optionalSecret,
  /** Secure-link codes, and the address and destination hashes of the links, pay and webhook limits. */
  LINK_CODE_SECRET: optionalSecret,
  /** The previous LINK_CODE_SECRET during a rotation: link codes made with it still match. */
  LINK_CODE_SECRET_PREVIOUS: optionalSecret,
  /** The MAC on a broadcast's preview token (M6 review W3). */
  BROADCAST_PREVIEW_SECRET: optionalSecret,
  FAKE_PROVIDERS_URL: z.string().url().optional(),
  SMTP_URL: z.string().default('smtp://localhost:1025'),
  MAIL_FROM: z.string().default('Rent Platform <no-reply@rent.local>'),
  OPS_ALERT_EMAIL: z.string().email().default('ops@rent.local'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_BUCKET_FILES: z.string().default('rent-files'),
  S3_BUCKET_EVIDENCE: z.string().default('rent-evidence'),
  LOCAL_KMS_MASTER_KEY: z.string().optional(),
  /**
   * M12 decision 7: the AWS KMS key that wraps field-encryption data keys (its ARN, a key id or an
   * alias). Set, the AWS KMS adapter is used; production refuses to start without it.
   */
  KMS_KEY_ID: z.string().min(1).optional(),
  /** The key's region when KMS_KEY_ID is not an ARN; otherwise the ARN's, else AWS_REGION. */
  KMS_REGION: z.string().min(1).optional(),
  BLIND_INDEX_MASTER_KEY: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Session limits (AD-06; docs/plans/M1.md section 4.5). Security settings, not law.
  STAFF_IDLE_MINUTES: minutes(30),
  STAFF_ABSOLUTE_MINUTES: minutes(12 * 60),
  PLATFORM_ADMIN_IDLE_MINUTES: minutes(15),
  TENANT_IDLE_MINUTES: minutes(30 * 24 * 60),
  TENANT_ABSOLUTE_MINUTES: minutes(180 * 24 * 60),
  ENROLMENT_ABSOLUTE_MINUTES: minutes(60),
  /** Better Auth's per-IP limits. Tests that sign in many times from one address turn them off. */
  AUTH_RATE_LIMITS: z.enum(['on', 'off']).default('on'),
  OTP_SENDS_PER_PHONE: z.coerce.number().int().positive().default(3),
  OTP_SEND_WINDOW_MINUTES: minutes(15),
  /**
   * The key apps/links sends with every links API call (M3 plan 4.15). Required in production;
   * elsewhere a shared development key stands in (DEV_LINKS_API_KEY).
   */
  LINKS_API_KEY: z.string().min(32).optional(),
  // M4b payments (plan decisions 3 to 5). Secrets come from the secrets manager, never the repo.
  /** Paystack's secret key: a test key everywhere until live collection is enabled (OQ-03). */
  PAYSTACK_SECRET_KEY: z.string().min(1).optional(),
  /** Live rent collection waits for counsel's opinion on Bank of Ghana licensing (OQ-03). */
  LIVE_RENT_COLLECTION: z.enum(['enabled', 'disabled']).default('disabled'),
  /** Who enabled live collection, from the deployment's configuration; the startup log names them. */
  LIVE_RENT_COLLECTION_ENABLED_BY: z.string().min(1).max(200).optional(),
  /** The platform-owned domain for the per-tenant customer email Paystack requires (OQ-06). */
  PAYMENTS_CUSTOMER_EMAIL_DOMAIN: z.string().min(3).max(253).optional(),
  /** The fake provider's secret key (apps/fake-providers), for its API and its webhooks. */
  FAKE_PAYMENTS_SECRET_KEY: z.string().optional(),
  // M6 messaging (plan decisions 1 to 5). Secrets come from the secrets manager, never the repo.
  /** Meta's system-user token for the Cloud API; WhatsApp runs on the fake provider without it. */
  META_ACCESS_TOKEN: z.string().min(1).optional(),
  /** Signs Meta's webhooks (X-Hub-Signature-256). The fake provider's dev secret stands in locally. */
  META_APP_SECRET: z.string().min(1).optional(),
  /** What Meta's webhook verification sends as hub.verify_token. */
  META_VERIFY_TOKEN: z.string().min(1).optional(),
  META_GRAPH_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/)
    .default('v23.0'),
  /** The shared platform number's phone number id: the default sender. */
  META_SHARED_PHONE_NUMBER_ID: z
    .string()
    .regex(/^\d{5,30}$/)
    .optional(),
  /** Hubtel SMS (decision 1): API ID, API Key and the approved sender ID. */
  HUBTEL_CLIENT_ID: z.string().min(1).optional(),
  HUBTEL_CLIENT_SECRET: z.string().min(1).optional(),
  HUBTEL_SENDER_ID: z
    .string()
    .regex(/^[A-Za-z0-9 ]{1,11}$/)
    .optional(),
  /** Our secrets on Hubtel's delivery and inbound callback URLs (Hubtel signs nothing). */
  SMS_STATUS_WEBHOOK_SECRET: z.string().min(16).optional(),
  SMS_INBOUND_WEBHOOK_SECRET: z.string().min(16).optional(),
  /** Postmark (decision 2): the server token; Mailpit over SMTP locally without it. */
  POSTMARK_SERVER_TOKEN: z.string().min(1).optional(),
  /** Our secrets on Postmark's inbound and delivery webhook URLs (Basic password or ?secret=). */
  EMAIL_INBOUND_WEBHOOK_SECRET: z.string().min(16).optional(),
  EMAIL_EVENTS_WEBHOOK_SECRET: z.string().min(16).optional(),
  /** The domain of email reply addresses (CM-10), `reply+<token>@EMAIL_INBOUND_DOMAIN`. */
  EMAIL_INBOUND_DOMAIN: z.string().min(3).max(253).optional(),
  /** Expo push (decision 5): an access token when the project requires one. */
  EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
  /**
   * M10: the API's test controls for the web e2e specs (`POST /_test/subscriptions/...`), for
   * platform admins only. Never in production: the config refuses it there.
   */
  E2E_TEST_CONTROLS: z.enum(['on', 'off']).default('off'),
  /**
   * M11: the e2e owner connection, for the one test control that must lift a check (ending an
   * OQ-29 cooling-off). Read only while E2E_TEST_CONTROLS is on; never set in production.
   */
  E2E_DATABASE_OWNER_URL: z.string().optional(),
  /**
   * M11 security review R3 F1: the addresses or CIDRs of the proxies in front of the API,
   * comma-separated (the load balancer, and the web app, which proxies /api/auth and /api/v1).
   * Fastify believes X-Forwarded-For only from these; unset, it uses the socket's address.
   * Required in production.
   */
  TRUSTED_PROXIES: z.string().min(1).optional(),
  /**
   * M12 decision 13: the header the edge overwrites with the client's address on every request
   * (CloudFront's `cloudfront-viewer-address`, `ip:port`). The API believes it only from a socket
   * inside TRUSTED_PROXIES (apps/api/src/auth/request-origin.ts); unset, the address comes from
   * the socket or X-Forwarded-For, as before.
   */
  CLIENT_IP_HEADER: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,64}$/)
    .transform((name) => name.toLowerCase())
    .optional(),
  /**
   * M11 decision 6: the malware scanner for uploads. `fake` (development and tests: only the EICAR
   * test file is infected) or `clamav` (clamd over TCP, `docker compose --profile scan`). The
   * documents module refuses `fake` in production.
   */
  MALWARE_SCANNER: z.enum(['fake', 'clamav']).default('fake'),
  CLAMAV_HOST: z.string().min(1).default('localhost'),
  CLAMAV_PORT: z.coerce.number().int().positive().max(65_535).default(3310),
});

export type AppConfig = z.infer<typeof configSchema>;

/**
 * The configuration a running API or worker uses (M11 review B5): NODE_ENV must be set, so a
 * deployment that forgets it fails at start rather than running with production's guards off
 * (NODE_ENV defaults to development for unit tests that build configurations by hand). The dev
 * scripts set it to development themselves.
 */
export function loadProcessConfig(
  env: Record<string, string | undefined> = process.env,
): AppConfig {
  const mode = env.NODE_ENV;
  if (mode !== 'development' && mode !== 'test' && mode !== 'production')
    throw new Error(
      'NODE_ENV must be set to development, test or production; a deployment sets production',
    );
  const config = loadConfig(env);
  // M12 decision 7: checked here, where a running API or worker starts, not in loadConfig, which
  // unit tests use to build production configurations without the split secrets.
  assertSecretsSplit(config);
  return config;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  // M12: a deployed task gets the database's host, port, name, user and password as separate
  // values (rotation rewrites only the user and password), so the URL is built from them when
  // DATABASE_URL itself is unset.
  const result = configSchema.safeParse({ ...env, DATABASE_URL: databaseUrlsFromEnv(env).appUrl });
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${problems}`);
  }
  const config = result.data;
  // M12 decision 10: fakes, test controls, the e2e owner connection and rate limits off are refused
  // in a production deployment, and allowed on staging even under NODE_ENV=production.
  const deployment = deploymentOf(config);
  if (deployment === 'production' && config.NODE_ENV !== 'production') {
    throw new Error('DEPLOYMENT=production needs NODE_ENV=production');
  }
  // M12 review M1: under NODE_ENV=production the deployment is production or staging, named;
  // `local` would switch every production guard off.
  if (config.NODE_ENV === 'production' && config.DEPLOYMENT === 'local') {
    throw new Error(
      'DEPLOYMENT=local cannot run under NODE_ENV=production: use staging or production',
    );
  }
  if (deployment === 'production' && config.FAKE_PROVIDERS_URL) {
    throw new Error('FAKE_PROVIDERS_URL must not be set in production');
  }
  if (deployment === 'production' && config.AUTH_RATE_LIMITS === 'off') {
    throw new Error('AUTH_RATE_LIMITS cannot be turned off in production');
  }
  if (deployment === 'production' && config.E2E_TEST_CONTROLS === 'on') {
    throw new Error('E2E_TEST_CONTROLS cannot be turned on in production');
  }
  // M11 review: the owner connection exists for one e2e test control; never in production.
  if (deployment === 'production' && config.E2E_DATABASE_OWNER_URL) {
    throw new Error('E2E_DATABASE_OWNER_URL must not be set in production');
  }
  // M11 security review R1 F11: the development secret is published in .env.example. (The API
  // refuses to start in production without TRUSTED_PROXIES: apps/api/src/auth/request-origin.ts.)
  if (
    config.NODE_ENV === 'production' &&
    (config.BETTER_AUTH_SECRET === DEV_BETTER_AUTH_SECRET ||
      config.BETTER_AUTH_SECRET.startsWith('dev-only'))
  ) {
    throw new Error('BETTER_AUTH_SECRET must be a secret of its own in production');
  }
  if (
    config.NODE_ENV === 'production' &&
    (!config.LINKS_API_KEY || config.LINKS_API_KEY === DEV_LINKS_API_KEY)
  ) {
    throw new Error('LINKS_API_KEY must be set to a secret of its own in production');
  }
  // M12 decision 7: a malformed versioned list stops any process, whatever its environment.
  if (config.BETTER_AUTH_SECRETS) versionedSecretsOf(config.BETTER_AUTH_SECRETS);
  // Decision 3 (OQ-03): no live rent collection until counsel's written opinion is in hand.
  if (
    config.PAYSTACK_SECRET_KEY?.startsWith('sk_live_') &&
    config.LIVE_RENT_COLLECTION !== 'enabled'
  )
    throw new Error(
      'A live Paystack key is set but LIVE_RENT_COLLECTION is not enabled: live rent collection waits for counsel (OQ-03)',
    );
  if (config.LIVE_RENT_COLLECTION === 'enabled' && !config.LIVE_RENT_COLLECTION_ENABLED_BY)
    throw new Error('LIVE_RENT_COLLECTION_ENABLED_BY must name who enabled live rent collection');
  if (
    config.NODE_ENV === 'production' &&
    config.PAYSTACK_SECRET_KEY &&
    !config.PAYMENTS_CUSTOMER_EMAIL_DOMAIN
  )
    throw new Error('PAYMENTS_CUSTOMER_EMAIL_DOMAIN must be set where payments are taken (OQ-06)');
  if (config.NODE_ENV === 'production') {
    // M6: real providers only, each with what it needs to verify its webhooks.
    if (
      config.META_ACCESS_TOKEN &&
      (!config.META_APP_SECRET || !config.META_SHARED_PHONE_NUMBER_ID)
    )
      throw new Error(
        'META_APP_SECRET and META_SHARED_PHONE_NUMBER_ID must be set with META_ACCESS_TOKEN',
      );
    if (
      config.HUBTEL_CLIENT_ID &&
      (!config.SMS_STATUS_WEBHOOK_SECRET || !config.SMS_INBOUND_WEBHOOK_SECRET)
    )
      throw new Error(
        'SMS_STATUS_WEBHOOK_SECRET and SMS_INBOUND_WEBHOOK_SECRET must be set with the Hubtel keys',
      );
    if (
      config.POSTMARK_SERVER_TOKEN &&
      (!config.EMAIL_EVENTS_WEBHOOK_SECRET ||
        !config.EMAIL_INBOUND_WEBHOOK_SECRET ||
        !config.EMAIL_INBOUND_DOMAIN)
    )
      throw new Error(
        'EMAIL_EVENTS_WEBHOOK_SECRET, EMAIL_INBOUND_WEBHOOK_SECRET and EMAIL_INBOUND_DOMAIN must be set with POSTMARK_SERVER_TOKEN',
      );
  }
  return config;
}

export type Deployment = 'local' | 'staging' | 'production';

/**
 * The deployment a configuration runs as (M12 decision 10): the DEPLOYMENT it names, else
 * `production` whenever NODE_ENV is production and `local` otherwise. A configuration built by
 * hand from another one with NODE_ENV changed to production, and no DEPLOYMENT, is production.
 */
export function deploymentOf(config: Pick<AppConfig, 'NODE_ENV' | 'DEPLOYMENT'>): Deployment {
  // Fails closed for a configuration built by hand: `local` under NODE_ENV=production, which
  // loadConfig refuses, counts as production (M12 review M1).
  if (config.NODE_ENV === 'production' && config.DEPLOYMENT !== 'staging') return 'production';
  return config.DEPLOYMENT ?? 'local';
}

/**
 * Whether messages and codes may go to contacts flagged as test contacts (M1): never in a
 * production deployment. Staging runs the Accra demo dataset, whose contacts are all test
 * contacts, against the fake providers (M12 decision 10).
 */
export function testContactsReachable(config: Pick<AppConfig, 'NODE_ENV' | 'DEPLOYMENT'>): boolean {
  return deploymentOf(config) !== 'production';
}

/**
 * M12 review S4: whether an adapter delivers to real people. The in-memory adapters, the fake
 * provider server's and an SMTP server that only captures (Mailpit) do not; every other adapter
 * does (Hubtel, Meta, Postmark, Expo, an SMTP relay).
 */
export function deliversForReal(adapter: {
  readonly provider: string;
  readonly capturesOnly?: boolean;
}): boolean {
  if (adapter.provider === 'memory' || adapter.provider === 'fake-providers') return false;
  return !(adapter.provider === 'smtp' && adapter.capturesOnly === true);
}

/**
 * Whether a message or code may go to a test contact through this adapter: never in a production
 * deployment, and elsewhere only through an adapter that delivers to nobody (M12 review S4), so a
 * provider's sandbox on staging never reaches the demo dataset's real-looking numbers.
 */
export function mayReachTestContact(
  config: Pick<AppConfig, 'NODE_ENV' | 'DEPLOYMENT'>,
  adapter: { readonly provider: string; readonly capturesOnly?: boolean },
): boolean {
  return testContactsReachable(config) && !deliversForReal(adapter);
}

/** Whether the API mounts its e2e test controls (M10): switched on, and never in production. */
export function testControlsEnabled(config: AppConfig): boolean {
  return config.E2E_TEST_CONTROLS === 'on' && deploymentOf(config) !== 'production';
}

/**
 * The secret Meta's webhooks are signed with: the configured one, or the fake provider's dev
 * secret outside production (apps/fake-providers DEFAULT_WHATSAPP_APP_SECRET). Never in production.
 */
export const DEV_WHATSAPP_APP_SECRET = 'fake-providers-whatsapp-app-secret-dev-only';
export function whatsappAppSecretOf(config: AppConfig): string | null {
  if (config.META_APP_SECRET) return config.META_APP_SECRET;
  return config.NODE_ENV === 'production' ? null : DEV_WHATSAPP_APP_SECRET;
}

/** Webhook secrets for Hubtel and Postmark: the configured one, or a dev stand-in locally. */
export const DEV_WEBHOOK_SECRET = 'dev-only-messaging-webhook-secret';
export function messagingWebhookSecretOf(
  config: AppConfig,
  which: 'sms_status' | 'sms_inbound' | 'email_inbound' | 'email_events',
): string | null {
  const configured = {
    sms_status: config.SMS_STATUS_WEBHOOK_SECRET,
    sms_inbound: config.SMS_INBOUND_WEBHOOK_SECRET,
    email_inbound: config.EMAIL_INBOUND_WEBHOOK_SECRET,
    email_events: config.EMAIL_EVENTS_WEBHOOK_SECRET,
  }[which];
  if (configured) return configured;
  return config.NODE_ENV === 'production' ? null : DEV_WEBHOOK_SECRET;
}

/** The reply-address domain (CM-10): the configured one, or a reserved test domain locally. */
export function emailInboundDomainOf(config: AppConfig): string {
  return config.EMAIL_INBOUND_DOMAIN ?? 'inbound.rent.invalid';
}

/** The customer-email domain: the configured one, or a reserved test domain outside production. */
export function customerEmailDomainOf(config: AppConfig): string {
  return config.PAYMENTS_CUSTOMER_EMAIL_DOMAIN ?? 'pay.rent.invalid';
}

/**
 * The development stand-in for LINKS_API_KEY, which apps/links uses when it has none. It is not
 * a secret: production refuses it, so a links app deployed without its key fails closed.
 */
export const DEV_LINKS_API_KEY = 'dev-only-links-api-key-not-a-secret-000000';

/** The development blind-index key in .env.example. Published, so production refuses it. */
export const DEV_BLIND_INDEX_MASTER_KEY = 'ZGV2LW9ubHktYmxpbmQtaW5kZXgta2V5LTMyYnl0ZSE=';

/** The development BETTER_AUTH_SECRET in .env.example. Published, so production refuses it. */
export const DEV_BETTER_AUTH_SECRET = 'dev-only-better-auth-secret-0000000000000000';

/** The key the links API accepts: the configured one, or the development stand-in outside production. */
export function linksApiKeyOf(config: AppConfig): string {
  return config.LINKS_API_KEY ?? DEV_LINKS_API_KEY;
}

// M12 decision 7: BETTER_AUTH_SECRET split into one secret per purpose ---------------------------

/** One of Better Auth's versioned secrets (its `secrets` option; BETTER_AUTH_SECRETS). */
export interface VersionedSecret {
  readonly version: number;
  readonly value: string;
}

/**
 * Better Auth's versioned list, `2:<new>,1:<old>`, current first (its own BETTER_AUTH_SECRETS
 * format). Each value is at least 32 characters and each version a distinct non-negative integer.
 */
export function versionedSecretsOf(list: string): VersionedSecret[] {
  const entries = list
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) throw new Error('BETTER_AUTH_SECRETS names no secret');
  const seen = new Set<number>();
  return entries.map((entry) => {
    const colon = entry.indexOf(':');
    const version = colon > 0 ? entry.slice(0, colon) : '';
    const value = entry.slice(colon + 1).trim();
    // Never the value itself in an error: it is a secret.
    if (!/^\d{1,9}$/.test(version))
      throw new Error('BETTER_AUTH_SECRETS entries are <version>:<secret>, the version a number');
    if (value.length < 32)
      throw new Error(`BETTER_AUTH_SECRETS version ${version} is shorter than 32 characters`);
    if (seen.has(Number(version)))
      throw new Error(`BETTER_AUTH_SECRETS lists version ${version} twice`);
    seen.add(Number(version));
    return { version: Number(version), value };
  });
}

/** A keyed-hash secret and, during a rotation, the one before it (still accepted, never written). */
export interface HashKeys {
  readonly current: string;
  readonly previous?: string;
}

/**
 * Outside production each split secret falls back to BETTER_AUTH_SECRET, so local stacks, tests
 * and their stored hashes need nothing new. A running production process never falls back:
 * `assertSecretsSplit` stops it first.
 */
const hashKeys = (current: string | undefined, previous: string | undefined, fallback: string) =>
  ({ current: current ?? fallback, ...(previous ? { previous } : {}) }) satisfies HashKeys;

/** Sign-in codes, backup codes, sign-in limit keys and the sign-in audit's address hash. */
export function signInHashKeysOf(config: AppConfig): HashKeys {
  return hashKeys(
    config.SIGN_IN_HASH_SECRET,
    config.SIGN_IN_HASH_SECRET_PREVIOUS,
    config.BETTER_AUTH_SECRET,
  );
}

/** Secure-link codes, and the address and destination hashes of the links, pay and webhook limits. */
export function linkCodeKeysOf(config: AppConfig): HashKeys {
  return hashKeys(
    config.LINK_CODE_SECRET,
    config.LINK_CODE_SECRET_PREVIOUS,
    config.BETTER_AUTH_SECRET,
  );
}

/** The MAC key of a broadcast's preview token. */
export function broadcastPreviewKeyOf(config: AppConfig): string {
  return config.BROADCAST_PREVIEW_SECRET ?? config.BETTER_AUTH_SECRET;
}

/**
 * M12 decision 7: a production API or worker (staging included) runs with every split secret set,
 * none of them a published development value, and no value serving two purposes. The previous
 * value of a secret during a rotation must differ from the current one. A legacy
 * BETTER_AUTH_SECRET may equal a versioned value: that is how it is retired.
 */
export function assertSecretsSplit(config: AppConfig): void {
  if (config.NODE_ENV !== 'production') return;
  const required = {
    SIGN_IN_HASH_SECRET: config.SIGN_IN_HASH_SECRET,
    LINK_CODE_SECRET: config.LINK_CODE_SECRET,
    BROADCAST_PREVIEW_SECRET: config.BROADCAST_PREVIEW_SECRET,
  };
  for (const [name, value] of Object.entries(required))
    if (!value) throw new Error(`${name} must be set in production (M12 decision 7)`);
  const betterAuth = [
    config.BETTER_AUTH_SECRET,
    ...(config.BETTER_AUTH_SECRETS
      ? versionedSecretsOf(config.BETTER_AUTH_SECRETS).map((s) => s.value)
      : []),
  ];
  const purposes: [string, string[]][] = [
    ['Better Auth', betterAuth],
    [
      'SIGN_IN_HASH_SECRET',
      [config.SIGN_IN_HASH_SECRET!, config.SIGN_IN_HASH_SECRET_PREVIOUS ?? ''],
    ],
    ['LINK_CODE_SECRET', [config.LINK_CODE_SECRET!, config.LINK_CODE_SECRET_PREVIOUS ?? '']],
    ['BROADCAST_PREVIEW_SECRET', [config.BROADCAST_PREVIEW_SECRET!]],
  ];
  const owner = new Map<string, string>();
  for (const [purpose, values] of purposes)
    for (const value of values.filter((v) => v.length > 0)) {
      if (value === DEV_BETTER_AUTH_SECRET || value.startsWith('dev-only'))
        throw new Error(`${purpose}: a development secret cannot run production`);
      const other = owner.get(value);
      if (other && other !== purpose)
        throw new Error(`${purpose} and ${other} share a value: each purpose has its own secret`);
      owner.set(value, purpose);
    }
  if (
    config.SIGN_IN_HASH_SECRET_PREVIOUS === config.SIGN_IN_HASH_SECRET ||
    config.LINK_CODE_SECRET_PREVIOUS === config.LINK_CODE_SECRET
  )
    throw new Error('A previous secret is the same as the current one: rotate to a new value');
}
