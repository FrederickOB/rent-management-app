import {
  ExpoPush,
  FakeProvidersSms,
  HubtelSms,
  InMemoryEmail,
  InMemorySms,
  isCaptureSmtpHost,
  PostmarkEmail,
  SmtpEmail,
} from '@rent/integrations';
import { describe, expect, it } from 'vitest';
import { deliversForReal, mayReachTestContact } from './config';

/**
 * M12 review S4: test contacts (the demo dataset's real-looking numbers) are messaged only through
 * an adapter that delivers to nobody, and never in a production deployment. A provider's sandbox
 * on staging therefore never reaches them.
 */
const staging = { NODE_ENV: 'production' as const, DEPLOYMENT: 'staging' as const };
const local = { NODE_ENV: 'development' as const, DEPLOYMENT: 'local' as const };
const production = { NODE_ENV: 'production' as const, DEPLOYMENT: 'production' as const };

describe('M12 review S4 test contacts only through adapters that deliver to nobody', () => {
  it('tells the fakes and a capturing SMTP server from real providers', () => {
    expect(deliversForReal(new InMemorySms())).toBe(false);
    expect(deliversForReal(new InMemoryEmail())).toBe(false);
    expect(deliversForReal(new FakeProvidersSms('http://localhost:4010'))).toBe(false);
    expect(deliversForReal(new SmtpEmail('smtp://localhost:1025', 'R <r@rent.local>'))).toBe(false);
    expect(deliversForReal(new SmtpEmail('smtp://mail:1025', 'R <r@rent.local>'))).toBe(false);
    // Staging's Mailpit, by its Cloud Map name.
    expect(
      deliversForReal(new SmtpEmail('smtp://mailpit.rent.internal:1025', 'R <r@rent.example>')),
    ).toBe(false);
    expect(
      deliversForReal(new HubtelSms({ clientId: 'id', clientSecret: 'secret', senderId: 'Rent' })),
    ).toBe(true);
    expect(
      deliversForReal(
        new PostmarkEmail({ serverToken: 'token', defaultFrom: 'R <r@rent.example>' }),
      ),
    ).toBe(true);
    expect(deliversForReal(new ExpoPush({}))).toBe(true);
    expect(
      deliversForReal(new SmtpEmail('smtp://smtp.relay.example:587', 'R <r@rent.example>')),
    ).toBe(true);
  });

  it('names only loopback, single-label and .internal hosts as capturing SMTP servers', () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      '::1',
      '[::1]',
      'mailpit',
      'mail',
      'host.docker.internal',
      'mailpit.rent.internal',
      'MAILPIT.RENT.INTERNAL',
    ])
      expect(isCaptureSmtpHost(host), host).toBe(true);
    for (const host of [
      'smtp.postmarkapp.com',
      'email-smtp.eu-west-1.amazonaws.com',
      'mailpit.internal.example.com',
      'smtp.internal.',
      '10.0.1.20',
    ])
      expect(isCaptureSmtpHost(host), host).toBe(false);
  });

  it('lets a test contact be reached through a fake locally and on staging, never through a real provider, and never in production', () => {
    const hubtel = new HubtelSms({ clientId: 'id', clientSecret: 'secret', senderId: 'Rent' });
    const fake = new FakeProvidersSms('http://fake-providers.rent.internal:4010');
    expect(mayReachTestContact(local, new InMemorySms())).toBe(true);
    expect(mayReachTestContact(staging, fake)).toBe(true);
    expect(mayReachTestContact(staging, hubtel)).toBe(false);
    expect(mayReachTestContact(local, hubtel)).toBe(false);
    expect(mayReachTestContact(production, new InMemorySms())).toBe(false);
    expect(mayReachTestContact(production, hubtel)).toBe(false);
  });
});
