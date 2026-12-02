/**
 * What each process gets in its environment: plain settings, and secrets by reference. A task
 * definition receives only its own process's entries (M12 plan 4.5), and no secret value ever
 * appears in a template: ECS fetches it from Secrets Manager when the task starts.
 */
import type { ISecret } from 'aws-cdk-lib/aws-secretsmanager';
import type { EnvironmentConfig, RotationVariable } from '../config';
import {
  appSecretsOf,
  CLIENT_IP_HEADER,
  DATABASE_NAME,
  INTERNAL_API_URL,
  internalHost,
  PORTS,
} from './app-contract';

export interface SecretRef {
  readonly secret: ISecret;
  /** A key of a JSON secret (database secrets); unset for a plain-string secret. */
  readonly field?: string;
}

export interface TaskEnvironment {
  readonly environment: Record<string, string>;
  readonly secrets: Record<string, SecretRef>;
}

/** What the environment is built from: references to the Data stack's resources. */
export interface EnvironmentInputs {
  readonly config: EnvironmentConfig;
  readonly databaseHost: string;
  readonly databasePort: string;
  readonly filesBucketName: string;
  readonly evidenceBucketName: string;
  readonly fieldKeyArn: string;
  /** `name` from APP_SECRETS to the secret. */
  readonly appSecrets: ReadonlyMap<string, ISecret>;
  readonly databaseSecrets: {
    readonly master: ISecret;
    readonly owner: ISecret;
    readonly appLogin: ISecret;
  };
  /** The hand-made secrets behind config's `rotationVariables`, referenced by name. */
  readonly rotationSecrets: ReadonlyMap<RotationVariable, ISecret>;
}

const origin = (host: string): string => `https://${host}`;

function databaseConnection(inputs: EnvironmentInputs): Record<string, string> {
  return {
    DATABASE_HOST: inputs.databaseHost,
    DATABASE_PORT: inputs.databasePort,
    DATABASE_NAME,
    // node-postgres then checks the server's certificate against the RDS bundle in the image.
    DATABASE_SSLMODE: 'verify-full',
  };
}

function secretsFor(
  inputs: EnvironmentInputs,
  consumer: 'api' | 'worker' | 'links' | 'fake-providers',
): Record<string, SecretRef> {
  const out: Record<string, SecretRef> = {};
  for (const entry of appSecretsOf(inputs.config)) {
    if (!entry.consumers.includes(consumer)) continue;
    const secret = inputs.appSecrets.get(entry.name);
    if (!secret) throw new Error(`secret ${entry.name} was not created`);
    const env = consumer === 'fake-providers' ? (entry.fakeEnv ?? entry.env) : entry.env;
    out[env] = { secret };
  }
  return out;
}

/** api and worker load the same configuration (packages/server/src/core/config.ts). */
function serverEnvironment(inputs: EnvironmentInputs, process: 'api' | 'worker'): TaskEnvironment {
  const { config } = inputs;
  const fakes = config.localStackServices !== null;
  const settings = config.appSettings;
  const environment: Record<string, string> = {
    NODE_ENV: 'production',
    DEPLOYMENT: config.name,
    LOG_LEVEL: 'info',
    API_BASE_URL: origin(config.hostnames.api),
    WEB_ORIGIN: origin(config.hostnames.web),
    LINKS_ORIGIN: origin(config.hostnames.links),
    TENANT_WEB_ORIGIN: origin(config.hostnames.tenant),
    ...databaseConnection(inputs),
    // The task role reaches S3 and KMS; no endpoint or access keys (M12 plan 4.6).
    AWS_REGION: config.region,
    S3_REGION: config.region,
    S3_BUCKET_FILES: inputs.filesBucketName,
    S3_BUCKET_EVIDENCE: inputs.evidenceBucketName,
    KMS_KEY_ID: inputs.fieldKeyArn,
    MALWARE_SCANNER: 'clamav',
    CLAMAV_HOST: internalHost('clamd'),
    CLAMAV_PORT: String(PORTS.clamd),
    MAIL_FROM: settings.mailFrom,
    OPS_ALERT_EMAIL: settings.opsAlertEmail,
    // OQ-03: no live rent collection until counsel's written opinion. Never `enabled` here.
    LIVE_RENT_COLLECTION: 'disabled',
  };
  if (process === 'api') {
    // Decision 13: the client's address comes from the header CloudFront sets, believed only from
    // inside the VPC (the load balancer and the web app's proxy).
    environment.TRUSTED_PROXIES = config.network.vpcCidr;
    environment.CLIENT_IP_HEADER = CLIENT_IP_HEADER;
  }
  if (settings.paymentsCustomerEmailDomain)
    environment.PAYMENTS_CUSTOMER_EMAIL_DOMAIN = settings.paymentsCustomerEmailDomain;
  if (settings.emailInboundDomain) environment.EMAIL_INBOUND_DOMAIN = settings.emailInboundDomain;
  if (settings.metaSharedPhoneNumberId)
    environment.META_SHARED_PHONE_NUMBER_ID = settings.metaSharedPhoneNumberId;
  if (settings.hubtelSenderId) environment.HUBTEL_SENDER_ID = settings.hubtelSenderId;
  if (fakes) {
    // Decision 10: staging only. DEPLOYMENT=staging is what lets the API accept these.
    environment.FAKE_PROVIDERS_URL = `http://${internalHost('fake-providers')}:${PORTS.fakeProviders}`;
    environment.SMTP_URL = `smtp://${internalHost('mailpit')}:${PORTS.mailpitSmtp}`;
  }
  if (config.e2eTestControls) environment.E2E_TEST_CONTROLS = 'on';
  // During an identity rotation only, and only into the api and the worker.
  const rotation: Record<string, SecretRef> = {};
  for (const variable of config.rotationVariables) {
    const secret = inputs.rotationSecrets.get(variable);
    if (!secret) throw new Error(`no secret for ${variable}`);
    rotation[variable] = { secret };
  }
  return {
    environment,
    secrets: {
      ...secretsFor(inputs, process),
      ...rotation,
      DATABASE_USER: { secret: inputs.databaseSecrets.appLogin, field: 'username' },
      DATABASE_PASSWORD: { secret: inputs.databaseSecrets.appLogin, field: 'password' },
    },
  };
}

export function apiEnvironment(inputs: EnvironmentInputs): TaskEnvironment {
  return serverEnvironment(inputs, 'api');
}

export function workerEnvironment(inputs: EnvironmentInputs): TaskEnvironment {
  return serverEnvironment(inputs, 'worker');
}

export function webEnvironment(inputs: EnvironmentInputs): TaskEnvironment {
  return {
    environment: {
      NODE_ENV: 'production',
      PORT: String(PORTS.web),
      HOSTNAME: '0.0.0.0',
      // Fixed at build time for the rewrites too; the same internal name in both environments.
      API_BASE_URL: INTERNAL_API_URL,
      WEB_ORIGIN: origin(inputs.config.hostnames.web),
      // M12 plan 4.2: every subdomain is HTTPS behind CloudFront. Never `preload`.
      HSTS_INCLUDE_SUBDOMAINS: 'on',
    },
    secrets: {},
  };
}

export function linksEnvironment(inputs: EnvironmentInputs): TaskEnvironment {
  return {
    environment: {
      NODE_ENV: 'production',
      PORT: String(PORTS.links),
      HOSTNAME: '0.0.0.0',
      API_BASE_URL: INTERNAL_API_URL,
      TENANT_WEB_ORIGIN: origin(inputs.config.hostnames.tenant),
      CLIENT_IP_HEADER,
      HSTS_INCLUDE_SUBDOMAINS: 'on',
    },
    secrets: secretsFor(inputs, 'links'),
  };
}

/** The one-off migration task: the owner role only (decision 6). */
export function migrationEnvironment(inputs: EnvironmentInputs): TaskEnvironment {
  return {
    environment: {
      NODE_ENV: 'production',
      DEPLOYMENT: inputs.config.name,
      ...databaseConnection(inputs),
    },
    secrets: {
      DATABASE_OWNER_USER: { secret: inputs.databaseSecrets.owner, field: 'username' },
      DATABASE_OWNER_PASSWORD: { secret: inputs.databaseSecrets.owner, field: 'password' },
    },
  };
}

/** The one-off bootstrap of a new instance: the master login, and the passwords it sets. */
export function dbBootstrapEnvironment(inputs: EnvironmentInputs): TaskEnvironment {
  const { master, owner, appLogin } = inputs.databaseSecrets;
  return {
    environment: {
      NODE_ENV: 'production',
      DEPLOYMENT: inputs.config.name,
      ...databaseConnection(inputs),
    },
    secrets: {
      DATABASE_MASTER_USER: { secret: master, field: 'username' },
      DATABASE_MASTER_PASSWORD: { secret: master, field: 'password' },
      DATABASE_OWNER_PASSWORD: { secret: owner, field: 'password' },
      DATABASE_APP_LOGIN_USER: { secret: appLogin, field: 'username' },
      DATABASE_APP_LOGIN_PASSWORD: { secret: appLogin, field: 'password' },
    },
  };
}

/** clamd as Compose runs it (docker-compose.yml): every upload scanned whole (M11 review). */
export function clamdEnvironment(): TaskEnvironment {
  return {
    environment: {
      CLAMD_CONF_StreamMaxLength: '100M',
      CLAMD_CONF_MaxFileSize: '100M',
      CLAMD_CONF_MaxScanSize: '400M',
      CLAMD_CONF_AlertExceedsMax: 'yes',
    },
    secrets: {},
  };
}

/**
 * The fake providers (staging only). The fake refuses NODE_ENV=production, so it runs as it does
 * in Compose. Its webhooks go to the API inside the VPC, signed with the secrets the API checks.
 */
export function fakeProvidersEnvironment(inputs: EnvironmentInputs): TaskEnvironment {
  const api = INTERNAL_API_URL;
  return {
    environment: {
      NODE_ENV: 'development',
      PORT: String(PORTS.fakeProviders),
      FAKE_PAYMENTS_WEBHOOK_URL: `${api}/webhooks/paystack`,
      FAKE_WHATSAPP_WEBHOOK_URL: `${api}/webhooks/whatsapp`,
      FAKE_IDENTITY_WEBHOOK_URL: '',
    },
    secrets: secretsFor(inputs, 'fake-providers'),
  };
}

/**
 * Hubtel and Postmark carry our secret on the callback URL (`?secret=`). ECS injects a secret
 * whole, so the fake's start command composes those four URLs from the injected secrets.
 */
export const FAKE_PROVIDERS_START = [
  `export FAKE_SMS_INBOUND_URL="${INTERNAL_API_URL}/webhooks/sms/inbound?secret=$SMS_INBOUND_WEBHOOK_SECRET"`,
  `export FAKE_SMS_STATUS_URL="${INTERNAL_API_URL}/webhooks/sms/status?secret=$SMS_STATUS_WEBHOOK_SECRET"`,
  `export FAKE_EMAIL_INBOUND_URL="${INTERNAL_API_URL}/webhooks/email/inbound?secret=$EMAIL_INBOUND_WEBHOOK_SECRET"`,
  `export FAKE_EMAIL_EVENTS_URL="${INTERNAL_API_URL}/webhooks/email/events?secret=$EMAIL_EVENTS_WEBHOOK_SECRET"`,
  'exec node_modules/.bin/tsx src/main.ts',
].join('; ');

export function mailpitEnvironment(): TaskEnvironment {
  return { environment: { MP_DATABASE: '/data/mailpit.db' }, secrets: {} };
}
