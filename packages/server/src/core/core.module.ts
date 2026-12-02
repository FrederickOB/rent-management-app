import {
  Global,
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
  type Provider,
} from '@nestjs/common';
import { createDatabase, type Database } from '@rent/db';
import {
  CallbackAlert,
  CompositeAlert,
  EmailAlert,
  FakeProvidersAddressLookup,
  FakeProvidersIdentityVerification,
  ExpoPush,
  FakeProvidersPush,
  FakeProvidersSms,
  FakeProvidersWhatsApp,
  HubtelSms,
  InMemoryIdentityVerification,
  InMemoryPush,
  InMemorySms,
  InMemoryWhatsApp,
  AwsKms,
  LocalKms,
  MetaWhatsApp,
  PostmarkEmail,
  S3Storage,
  SmtpEmail,
  type AddressLookupPort,
  type PushPort,
  type WhatsAppPort,
  type AlertPort,
  type EmailPort,
  type IdentityVerificationPort,
  type KeyManagementPort,
  type SmsPort,
  type StoragePort,
} from '@rent/integrations';
import { systemClock, type Clock } from './clock';
import { DEV_BLIND_INDEX_MASTER_KEY, deploymentOf, loadConfig, type AppConfig } from './config';
import { DbKeyStore } from './crypto/db-key-store';
import { FieldCipher } from './crypto/field-cipher';
import { IdempotencyStore } from './idempotency';
import { PaymentProviders, paymentProvidersFor } from './payment-providers';
import { createLogger, type AppLogger } from './logging/logger';
import { poolErrorLogger } from './pool-errors';
import { StoredAlert } from './stored-alert';
import {
  ADDRESS_LOOKUP_PORT,
  ALERT_PORT,
  CLOCK,
  CONFIG,
  DATABASE,
  EMAIL_PORT,
  FIELD_CIPHER,
  IDENTITY_VERIFICATION_PORT,
  KMS_PORT,
  LOGGER,
  PAYMENT_PROVIDERS,
  PUSH_PORT,
  SMS_PORT,
  STORAGE_PORT,
  WHATSAPP_PORT,
} from './tokens';

export interface CoreOptions {
  readonly config?: AppConfig;
  readonly database?: Database;
  readonly logger?: AppLogger;
  readonly clock?: Clock;
  readonly sms?: SmsPort;
  readonly email?: EmailPort;
  /** M6: WhatsApp and push; tests pass in-memory fakes. */
  readonly whatsapp?: WhatsAppPort;
  readonly push?: PushPort;
  readonly storage?: StoragePort;
  readonly alerts?: AlertPort;
  /** Null switches lookups off; see addressLookupFor. */
  readonly addressLookup?: AddressLookupPort | null;
  /** Null switches identity checks off; see identityVerificationFor. */
  readonly identityVerification?: IdentityVerificationPort | null;
  /** The payment providers (M4b); tests pass in-memory fakes. */
  readonly payments?: PaymentProviders;
  readonly applicationName?: string;
}

function smsFor(config: AppConfig): SmsPort {
  // M6 decision 1: Hubtel when its keys are set; the fake provider locally.
  if (config.HUBTEL_CLIENT_ID && config.HUBTEL_CLIENT_SECRET)
    return new HubtelSms({
      clientId: config.HUBTEL_CLIENT_ID,
      clientSecret: config.HUBTEL_CLIENT_SECRET,
      senderId: config.HUBTEL_SENDER_ID ?? 'RentPlatfrm',
    });
  if (config.FAKE_PROVIDERS_URL) return new FakeProvidersSms(config.FAKE_PROVIDERS_URL);
  if (config.NODE_ENV === 'production') throw new Error('No SMS gateway is configured');
  return new InMemorySms();
}

/** M6 decision 2: Postmark when its token is set; Mailpit over SMTP otherwise. */
function emailFor(config: AppConfig): EmailPort {
  if (config.POSTMARK_SERVER_TOKEN)
    return new PostmarkEmail({
      serverToken: config.POSTMARK_SERVER_TOKEN,
      defaultFrom: config.MAIL_FROM,
    });
  return new SmtpEmail(config.SMTP_URL, config.MAIL_FROM);
}

/** M6 decision 3: Meta's Cloud API when its token is set; the fake provider locally. */
function whatsappFor(config: AppConfig): WhatsAppPort {
  if (config.META_ACCESS_TOKEN && config.META_SHARED_PHONE_NUMBER_ID)
    return new MetaWhatsApp({
      accessToken: config.META_ACCESS_TOKEN,
      graphVersion: config.META_GRAPH_VERSION,
      defaultPhoneNumberId: config.META_SHARED_PHONE_NUMBER_ID,
    });
  if (config.FAKE_PROVIDERS_URL) return new FakeProvidersWhatsApp(config.FAKE_PROVIDERS_URL);
  if (config.NODE_ENV === 'production') throw new Error('No WhatsApp provider is configured');
  return new InMemoryWhatsApp();
}

/**
 * M6 decision 5: Expo's push service; the fake provider locally, and on staging, which runs the
 * fakes under NODE_ENV=production (M12 decision 10; a production deployment refuses the fakes).
 */
function pushFor(config: AppConfig): PushPort {
  if (config.EXPO_ACCESS_TOKEN) return new ExpoPush({ accessToken: config.EXPO_ACCESS_TOKEN });
  if (config.FAKE_PROVIDERS_URL && deploymentOf(config) !== 'production')
    return new FakeProvidersPush(config.FAKE_PROVIDERS_URL);
  if (config.NODE_ENV === 'production') return new ExpoPush({});
  return new InMemoryPush();
}

/**
 * GhanaPost GPS lookups (PR-03, OQ-23). There is no licensed source yet, so lookups run only
 * against the fake provider; elsewhere they are off and addresses are typed by hand.
 */
function addressLookupFor(config: AppConfig): AddressLookupPort | null {
  return config.FAKE_PROVIDERS_URL
    ? new FakeProvidersAddressLookup(config.FAKE_PROVIDERS_URL)
    : null;
}

/**
 * Biometric identity checks (TL-02; OQ-22, OQ-39). No provider contract is signed yet, so checks
 * run against the fake provider locally and in memory in tests; in production they stay off
 * until the real adapter arrives, and staff see that checks are unavailable.
 */
function identityVerificationFor(config: AppConfig): IdentityVerificationPort | null {
  if (config.FAKE_PROVIDERS_URL)
    return new FakeProvidersIdentityVerification(config.FAKE_PROVIDERS_URL);
  if (config.NODE_ENV === 'production') return null;
  return new InMemoryIdentityVerification();
}

function storageFor(config: AppConfig): StoragePort {
  return new S3Storage({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    credentials:
      config.S3_ACCESS_KEY_ID && config.S3_SECRET_ACCESS_KEY
        ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY }
        : undefined,
  });
}

/**
 * M12 decision 7: AWS KMS when KMS_KEY_ID is set; the local stand-in otherwise, never in
 * production, which refuses to start without KMS_KEY_ID.
 */
export function kmsFor(config: AppConfig): KeyManagementPort {
  if (config.KMS_KEY_ID)
    return new AwsKms({
      keyId: config.KMS_KEY_ID,
      ...(config.KMS_REGION ? { region: config.KMS_REGION } : {}),
    });
  if (config.NODE_ENV === 'production')
    throw new Error('KMS_KEY_ID must be set in production (the local KMS stand-in is refused)');
  if (!config.LOCAL_KMS_MASTER_KEY)
    throw new Error('No KMS is configured: set KMS_KEY_ID, or LOCAL_KMS_MASTER_KEY locally');
  return new LocalKms(config.LOCAL_KMS_MASTER_KEY);
}

/**
 * Field encryption (CLAUDE.md section 10). M12 review S6: production refuses the development
 * blind-index key published in .env.example, as it refuses the development auth secret.
 */
export function fieldCipherFor(
  config: AppConfig,
  kms: KeyManagementPort,
  database: Database,
): FieldCipher {
  if (!config.BLIND_INDEX_MASTER_KEY) throw new Error('BLIND_INDEX_MASTER_KEY is not set');
  if (
    config.NODE_ENV === 'production' &&
    config.BLIND_INDEX_MASTER_KEY === DEV_BLIND_INDEX_MASTER_KEY
  )
    throw new Error('BLIND_INDEX_MASTER_KEY must be a secret of its own in production');
  return new FieldCipher(
    kms,
    new DbKeyStore(database),
    Buffer.from(config.BLIND_INDEX_MASTER_KEY, 'base64'),
  );
}

@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly database: Database) {}
  async onApplicationShutdown(): Promise<void> {
    await this.database.close();
  }
}

/** Process-wide services every module may inject: config, database, logger, clock and ports. */
@Global()
@Module({})
export class CoreModule {
  static forRoot(options: CoreOptions = {}): DynamicModule {
    const config = options.config ?? loadConfig();
    const logger = options.logger ?? createLogger({ level: config.LOG_LEVEL });
    const providers: Provider[] = [
      { provide: CONFIG, useValue: config },
      { provide: CLOCK, useValue: options.clock ?? systemClock },
      { provide: LOGGER, useValue: logger },
      {
        provide: DATABASE,
        useFactory: () =>
          options.database ??
          createDatabase(config.DATABASE_URL, {
            applicationName: options.applicationName ?? 'rent',
            // M11: an ended idle connection is a warning in this process's log (code only).
            onError: poolErrorLogger(logger),
          }),
      },
      { provide: SMS_PORT, useFactory: () => options.sms ?? smsFor(config) },
      { provide: EMAIL_PORT, useFactory: () => options.email ?? emailFor(config) },
      { provide: WHATSAPP_PORT, useFactory: () => options.whatsapp ?? whatsappFor(config) },
      { provide: PUSH_PORT, useFactory: () => options.push ?? pushFor(config) },
      { provide: STORAGE_PORT, useFactory: () => options.storage ?? storageFor(config) },
      {
        provide: ADDRESS_LOOKUP_PORT,
        useFactory: () =>
          options.addressLookup === undefined ? addressLookupFor(config) : options.addressLookup,
      },
      {
        provide: IDENTITY_VERIFICATION_PORT,
        useFactory: () =>
          options.identityVerification === undefined
            ? identityVerificationFor(config)
            : options.identityVerification,
      },
      { provide: KMS_PORT, useFactory: () => kmsFor(config) },
      {
        provide: PAYMENT_PROVIDERS,
        useFactory: () => options.payments ?? paymentProvidersFor(config),
      },
      {
        provide: IdempotencyStore,
        inject: [DATABASE],
        useFactory: (database: Database) => new IdempotencyStore(database),
      },
      {
        provide: FIELD_CIPHER,
        inject: [KMS_PORT, DATABASE],
        useFactory: (kms: KeyManagementPort, database: Database) =>
          fieldCipherFor(config, kms, database),
      },
      {
        provide: ALERT_PORT,
        inject: [EMAIL_PORT, DATABASE],
        // M10 decision 15: every alert is also stored (alert_event) for the console's health page.
        useFactory: (email: EmailPort, database: Database) =>
          new StoredAlert(
            options.alerts ??
              new CompositeAlert([
                new CallbackAlert((alert) =>
                  logger.error(
                    {
                      alert: { severity: alert.severity, code: alert.code, context: alert.context },
                    },
                    alert.message,
                  ),
                ),
                new EmailAlert(email, config.OPS_ALERT_EMAIL),
              ]),
            database,
            logger,
          ),
      },
    ];
    return {
      module: CoreModule,
      providers: [...providers, ...(options.database ? [] : [DatabaseLifecycle])],
      exports: [
        CONFIG,
        CLOCK,
        LOGGER,
        DATABASE,
        SMS_PORT,
        EMAIL_PORT,
        WHATSAPP_PORT,
        PUSH_PORT,
        STORAGE_PORT,
        ADDRESS_LOOKUP_PORT,
        IDENTITY_VERIFICATION_PORT,
        KMS_PORT,
        FIELD_CIPHER,
        ALERT_PORT,
        PAYMENT_PROVIDERS,
        IdempotencyStore,
      ],
    };
  }
}
