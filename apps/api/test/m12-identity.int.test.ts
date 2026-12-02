import { createLogger, type AppConfig } from '@rent/server/core';
import { generate } from 'otplib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../src/app';
import {
  addMembership,
  createCompany,
  createPerson,
  Device,
  enrolStaff,
  owner,
  startApi,
  superuser,
  type TestApi,
} from './support';

/** Cloning a test database can be slow on a busy machine: hooks get longer than the default. */
const HOOK_TIMEOUT_MS = 300_000;
vi.setConfig({ testTimeout: HOOK_TIMEOUT_MS });

/**
 * M12a identity items over HTTP (docs/plans/M12.md decisions 7 and 13, section 4.9): the client
 * address behind the edge, the sign-in TOTP reuse guard, and the split auth secrets.
 */

const PASSWORD = 'correct horse battery staple';
const REASON = 'Incident 2026-11-18: session cookie key may have leaked';
let emails = 0;
const nextEmail = (tag: string) => `${tag}.${(emails += 1)}@m12-identity.invalid`;

async function staffMember(target: TestApi, tag: string) {
  const email = nextEmail(tag);
  const { personId } = await createPerson(target, { name: tag, email, password: PASSWORD });
  await addMembership(
    target,
    await createCompany(target, 'agency', `M12 ${email}`),
    personId,
    'property_manager',
  );
  return { email, personId };
}

describe('M12 decision 13 CLIENT_IP_HEADER: the client address behind CloudFront', () => {
  let edge: TestApi;
  let direct: TestApi;

  beforeAll(async () => {
    // The test client connects from loopback: listed here as the load balancer would be.
    edge = await startApi({
      AUTH_RATE_LIMITS: 'on',
      TRUSTED_PROXIES: '127.0.0.1/32, ::1/128',
      CLIENT_IP_HEADER: 'cloudfront-viewer-address',
    } as Partial<AppConfig>);
    // The same header from a client that is not a listed proxy.
    direct = await startApi({
      AUTH_RATE_LIMITS: 'on',
      TRUSTED_PROXIES: '10.0.0.0/8',
      CLIENT_IP_HEADER: 'cloudfront-viewer-address',
    } as Partial<AppConfig>);
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await edge?.close();
    await direct?.close();
  }, HOOK_TIMEOUT_MS);

  const signIn = async (target: TestApi, headers: Record<string, string>) => {
    const { email, personId } = await staffMember(target, 'edge');
    const response = await new Device(target.baseUrl).call('/api/auth/sign-in/email', {
      body: { email, password: PASSWORD },
      headers,
    });
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    const [row] = await owner(target, 'select ip_address from session where user_id = $1', [
      personId,
    ]);
    return String(row!.ip_address);
  };

  it('takes the address CloudFront wrote, without its port, for IPv4 and IPv6', async () => {
    expect(await signIn(edge, { 'cloudfront-viewer-address': '198.51.100.10:46532' })).toBe(
      '198.51.100.10',
    );
    // Better Auth keeps an IPv6 client as its /64 network, written out in full.
    expect(await signIn(edge, { 'cloudfront-viewer-address': '2001:db8::7:46532' })).toBe(
      '2001:0db8:0000:0000:0000:0000:0000:0000',
    );
  });

  it('wins over X-Forwarded-For from the same proxy', async () => {
    expect(
      await signIn(edge, {
        'cloudfront-viewer-address': '198.51.100.11:1234',
        'x-forwarded-for': '203.0.113.50, 203.0.113.51',
      }),
    ).toBe('198.51.100.11');
  });

  it('is ignored from a client that is not a listed proxy', async () => {
    expect(await signIn(direct, { 'cloudfront-viewer-address': '198.51.100.12:46532' })).toMatch(
      /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/,
    );
  });

  it('counts one client however its port changes, and two clients apart (the per-IP limit)', async () => {
    const attempt = (address: string) =>
      new Device(edge.baseUrl).call('/api/auth/sign-in/email', {
        body: { email: nextEmail('nobody'), password: 'not the password at all' },
        headers: { 'cloudfront-viewer-address': address },
      });
    const sameClient: number[] = [];
    for (let port = 40_000; port < 40_007; port += 1)
      sameClient.push((await attempt(`192.0.2.77:${port}`)).status);
    expect(sameClient.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(sameClient.slice(5)).toEqual([429, 429]);
    // Another client behind the same edge is not held back by the first one's limit.
    expect((await attempt('192.0.2.78:40000')).status).toBe(401);
  });

  it('gives the sign-in audit the same address hash for one client on different ports', async () => {
    await createCompany(edge, 'platform', 'Platform');
    const ipHashOf = async (address: string, phone: string) => {
      const { personId } = await createPerson(edge, { name: 'Tenant', phone });
      const device = new Device(edge.baseUrl);
      const headers = { 'cloudfront-viewer-address': address };
      await device.call('/api/auth/phone-number/send-otp', {
        body: { phoneNumber: phone },
        headers,
      });
      const code = /\b(\d{6})\b/.exec(edge.sms.lastTo(phone)!.body)![1]!;
      const verified = await device.call('/api/auth/phone-number/verify', {
        body: { phoneNumber: phone, code },
        headers,
      });
      expect(verified.status, JSON.stringify(verified.json)).toBe(200);
      const [event] = await superuser(
        edge,
        `select data->>'ipHash' as ip_hash from audit_event
          where action = 'auth.signed_in' and actor_person_id = $1`,
        [personId],
      );
      return String(event!.ip_hash);
    };
    const first = await ipHashOf('198.51.100.20:1111', '+233207300001');
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(await ipHashOf('198.51.100.20:2222', '+233207300002')).toBe(first);
    expect(await ipHashOf('198.51.100.21:1111', '+233207300003')).not.toBe(first);
  });
});

// M11 founder decision 9, switched on in M12 --------------------------------------------------------

const STEP_MS = 30_000;
const secretOf = (totpURI: string) => new URL(totpURI).searchParams.get('secret')!;
const codeAt = (totpURI: string, step: number): Promise<string> =>
  generate({ secret: secretOf(totpURI), epoch: step * 30 });
const stepNow = () => Math.floor(Date.now() / STEP_MS);

describe('M11 founder decision 9 (M12): a sign-in authenticator code is accepted once', () => {
  let api: TestApi;

  beforeAll(async () => {
    api = await startApi({ AUTH_RATE_LIMITS: 'off' });
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api?.close();
  }, HOOK_TIMEOUT_MS);

  async function enrolled(tag: string) {
    const { email, personId } = await staffMember(api, tag);
    const { totpURI } = await enrolStaff(api, email, PASSWORD);
    return { email, personId, totpURI };
  }

  async function passwordStep(email: string, userAgent = 'vitest-device') {
    const device = new Device(api.baseUrl, userAgent);
    const signIn = await device.call('/api/auth/sign-in/email', {
      body: { email, password: PASSWORD },
    });
    expect(signIn.json.twoFactorRedirect).toBe(true);
    return device;
  }

  const verify = (device: Device, code: string) =>
    device.call('/api/auth/two-factor/verify-totp', { body: { code } });

  it('refuses the same code on a second sign-in, with its own error, and audits it', async () => {
    const { email, personId, totpURI } = await enrolled('reuse');
    const step = stepNow();
    const code = await codeAt(totpURI, step);
    const laptop = await passwordStep(email, 'laptop');
    expect((await verify(laptop, code)).status).toBe(200);
    expect((await laptop.call('/me')).status).toBe(200);

    const phone = await passwordStep(email, 'phone');
    const reused = await verify(phone, code);
    expect(reused.status).toBe(401);
    expect(reused.json).toMatchObject({ code: 'TOTP_CODE_REUSED' });
    expect((await phone.call('/me')).status).toBe(401);
    const failures = await superuser(
      api,
      `select data from audit_event where action = 'auth.sign_in_failed' and record_id = $1`,
      [personId],
    );
    expect(failures.map((f) => f.data)).toContainEqual({ step: 'totp', reason: 'code_reused' });

    // The next code works, on the same challenge.
    expect((await verify(phone, await codeAt(totpURI, step + 1))).status).toBe(200);
    expect((await phone.call('/me')).status).toBe(200);
    // And a code from an earlier step is refused after a later one, though still in its window.
    const tablet = await passwordStep(email, 'tablet');
    expect((await verify(tablet, await codeAt(totpURI, step))).json).toMatchObject({
      code: 'TOTP_CODE_REUSED',
    });
  });

  it('lets one of two sign-ins racing with the same code through, never both', async () => {
    const { email, totpURI } = await enrolled('race');
    const code = await codeAt(totpURI, stepNow());
    const devices = await Promise.all([passwordStep(email, 'one'), passwordStep(email, 'two')]);
    const results = await Promise.all(devices.map((d) => verify(d, code)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('shares the step-up’s guard: a code confirmed in a step-up does not sign in, and the reverse', async () => {
    const { email, totpURI } = await enrolled('shared');
    const step = stepNow();
    const laptop = await passwordStep(email, 'laptop');
    expect((await verify(laptop, await codeAt(totpURI, step))).status).toBe(200);
    // New backup codes need a step-up code (R1 F9): the sign-in's code is refused there.
    const stepUp = (code: string) =>
      laptop.call('/api/auth/two-factor/generate-backup-codes', {
        body: { password: PASSWORD, code },
      });
    expect((await stepUp(await codeAt(totpURI, step))).status).toBe(400);
    expect((await stepUp(await codeAt(totpURI, step + 1))).status).toBe(200);
    // That step-up's code then does not sign in.
    const phone = await passwordStep(email, 'phone');
    expect((await verify(phone, await codeAt(totpURI, step + 1))).json).toMatchObject({
      code: 'TOTP_CODE_REUSED',
    });
  });

  it('claims nothing for a wrong code: Better Auth refuses it and the right code still works', async () => {
    const { email, totpURI } = await enrolled('wrong');
    const step = stepNow();
    const right = await codeAt(totpURI, step);
    const valid = new Set(
      await Promise.all([step - 1, step, step + 1].map((s) => codeAt(totpURI, s))),
    );
    let wrong = 123_456;
    while (valid.has(String(wrong))) wrong += 1;
    const device = await passwordStep(email);
    const refused = await verify(device, String(wrong));
    expect(refused.status).toBe(401);
    expect(refused.json.code).not.toBe('TOTP_CODE_REUSED');
    expect((await verify(device, right)).status).toBe(200);
  });

  it('leaves enrolment as it was: the code that enrols does not stop the first sign-in', async () => {
    const { email, totpURI } = await enrolled('enrolment');
    // enrolStaff confirmed enrolment with the current code; the first sign-in may use it too.
    const step = stepNow();
    const device = await passwordStep(email);
    const first = await verify(device, await codeAt(totpURI, step));
    expect(first.status, JSON.stringify(first.json)).toBe(200);
  });
});

// M12 decision 7: the split secrets and their rotation, over HTTP -----------------------------------

describe('M12 decision 7 rotation: rotating each secret signs out nobody', () => {
  let a: TestApi;
  const siblings: { close(): Promise<void> }[] = [];
  const s = (tag: string) => `${tag}-rotation-${'0123456789abcdef'.repeat(3)}`;

  beforeAll(async () => {
    a = await startApi({ AUTH_RATE_LIMITS: 'off' });
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    for (const sibling of siblings) await sibling.close();
    await a?.close();
  }, HOOK_TIMEOUT_MS);

  /** Another API process on the same database, configured as after a rotation. */
  async function restartedWith(overrides: Partial<AppConfig>): Promise<string> {
    const app = await createApiApp({
      config: { ...a.config, ...overrides },
      database: a.database,
      sms: a.sms,
      email: a.email,
      storage: a.storage,
      logger: createLogger({ level: 'warn' }),
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    siblings.push(app);
    return (await app.getUrl()).replace('[::1]', '127.0.0.1');
  }

  /** The same browser or phone, talking to another process. */
  const sameDevice = (baseUrl: string, device: Device) => (path: string) =>
    new Device(baseUrl).call(path, { headers: { cookie: device.cookieHeader() } });

  it('lets the tasks of a rolling deploy overlap: the new key is accepted everywhere before it signs', async () => {
    const legacy = a.config.BETTER_AUTH_SECRET;
    const phoneSignIn = async (baseUrl: string, phone: string) => {
      await createPerson(a, { name: 'Overlap tenant', phone });
      const device = new Device(baseUrl, 'overlap');
      await device.call('/api/auth/phone-number/send-otp', { body: { phoneNumber: phone } });
      const code = /\b(\d{6})\b/.exec(a.sms.lastTo(phone)!.body)![1]!;
      const verified = await device.call('/api/auth/phone-number/verify', {
        body: { phoneNumber: phone, code },
      });
      expect(verified.status, JSON.stringify(verified.json)).toBe(200);
      return device;
    };
    // Deploy 1, introduce: the old key stays current (as version 0); the new one is only accepted.
    const introduced = await restartedWith({ BETTER_AUTH_SECRETS: `0:${legacy},1:${s('next')}` });
    // Deploy 2, switch: the new key signs.
    const switched = await restartedWith({ BETTER_AUTH_SECRETS: `1:${s('next')},0:${legacy}` });
    const fromSwitched = await phoneSignIn(switched, '+233207400011');
    expect((await sameDevice(introduced, fromSwitched)('/me')).status).toBe(200);
    // A task from before the rotation never accepts it: why the introduce deploy comes first.
    expect((await sameDevice(a.baseUrl, fromSwitched)('/me')).status).toBe(401);
    const fromIntroduced = await phoneSignIn(introduced, '+233207400012');
    expect((await sameDevice(switched, fromIntroduced)('/me')).status).toBe(200);
    expect((await sameDevice(a.baseUrl, fromIntroduced)('/me')).status).toBe(200);
  });

  it('keeps cookies, authenticators, backup codes and codes in flight working across two rotations', async () => {
    const legacy = a.config.BETTER_AUTH_SECRET;
    // Before: one secret. A staff member signed in on a laptop, a tenant on a phone.
    const staff = await staffMember(a, 'rotation');
    const { totpURI, backupCodes } = await enrolStaff(a, staff.email, PASSWORD);
    const step = stepNow();
    const laptop = new Device(a.baseUrl, 'laptop');
    await laptop.call('/api/auth/sign-in/email', {
      body: { email: staff.email, password: PASSWORD },
    });
    expect(
      (
        await laptop.call('/api/auth/two-factor/verify-totp', {
          body: { code: await codeAt(totpURI, step) },
        })
      ).status,
    ).toBe(200);
    const tenantPhone = '+233207400001';
    await createPerson(a, { name: 'Rotation tenant', phone: tenantPhone });
    const phone = new Device(a.baseUrl, 'phone');
    await phone.call('/api/auth/phone-number/send-otp', { body: { phoneNumber: tenantPhone } });
    const code = /\b(\d{6})\b/.exec(a.sms.lastTo(tenantPhone)!.body)![1]!;
    expect(
      (
        await phone.call('/api/auth/phone-number/verify', {
          body: { phoneNumber: tenantPhone, code },
        })
      ).status,
    ).toBe(200);
    // A second tenant asked for a code just before the rotation.
    const lateTenant = '+233207400002';
    await createPerson(a, { name: 'Late tenant', phone: lateTenant });
    await new Device(a.baseUrl).call('/api/auth/phone-number/send-otp', {
      body: { phoneNumber: lateTenant },
    });
    const lateCode = /\b(\d{6})\b/.exec(a.sms.lastTo(lateTenant)!.body)![1]!;

    // First rotation: Better Auth gets version 1; the sign-in hash secret gets its own value,
    // with the old one (BETTER_AUTH_SECRET, its development fallback) as previous.
    const b = await restartedWith({
      BETTER_AUTH_SECRETS: `1:${s('v1')}`,
      SIGN_IN_HASH_SECRET: s('sign-in'),
      SIGN_IN_HASH_SECRET_PREVIOUS: legacy,
    });
    expect((await sameDevice(b, laptop)('/me')).status).toBe(200);
    expect((await sameDevice(b, phone)('/me')).status).toBe(200);
    expect(
      (
        await new Device(b).call('/api/auth/phone-number/verify', {
          body: { phoneNumber: lateTenant, code: lateCode },
        })
      ).status,
    ).toBe(200);
    // The authenticator enrolled before still signs in (its secret, encrypted with the old key).
    const tablet = new Device(b, 'tablet');
    await tablet.call('/api/auth/sign-in/email', {
      body: { email: staff.email, password: PASSWORD },
    });
    expect(
      (
        await tablet.call('/api/auth/two-factor/verify-totp', {
          body: { code: await codeAt(totpURI, step + 1) },
        })
      ).status,
    ).toBe(200);
    // So does a backup code made before (hashed with the previous sign-in secret).
    const spare = new Device(b, 'spare');
    await spare.call('/api/auth/sign-in/email', {
      body: { email: staff.email, password: PASSWORD },
    });
    expect(
      (
        await spare.call('/api/auth/two-factor/verify-backup-code', {
          body: { code: backupCodes[0] },
        })
      ).status,
    ).toBe(200);
    // Someone enrolling now gets a secret encrypted with version 1.
    const newcomer = await staffMember(a, 'newcomer');
    const newDevice = new Device(b, 'newcomer');
    await newDevice.call('/api/auth/sign-in/email', {
      body: { email: newcomer.email, password: PASSWORD },
    });
    const enable = await newDevice.call('/api/auth/two-factor/enable', {
      body: { password: PASSWORD },
    });
    const newURI = String(enable.json.totpURI);
    expect(
      (
        await newDevice.call('/api/auth/two-factor/verify-totp', {
          body: { code: await codeAt(newURI, stepNow()) },
        })
      ).status,
    ).toBe(200);
    const [stored] = await owner(a, 'select secret from two_factor where user_id = $1', [
      newcomer.personId,
    ]);
    expect(String(stored!.secret)).toMatch(/^\$ba\$1\$/);

    // Second rotation: version 2 is current; version 1 and the pre-versioning key still read.
    const c = await restartedWith({
      BETTER_AUTH_SECRETS: `2:${s('v2')},1:${s('v1')}`,
      SIGN_IN_HASH_SECRET: s('sign-in'),
    });
    expect((await sameDevice(c, laptop)('/me')).status).toBe(200);
    expect((await sameDevice(c, tablet)('/me')).status).toBe(200);
    expect((await sameDevice(c, newDevice)('/me')).status).toBe(200);
    const newcomerAgain = new Device(c, 'newcomer-2');
    await newcomerAgain.call('/api/auth/sign-in/email', {
      body: { email: newcomer.email, password: PASSWORD },
    });
    expect(
      (
        await newcomerAgain.call('/api/auth/two-factor/verify-totp', {
          body: { code: await codeAt(newURI, stepNow() + 1) },
        })
      ).status,
    ).toBe(200);

    // Retiring version 1: a cookie still signed with it now signs that device out, as the runbook
    // warns. (The tablet's cookie was signed with version 1 on b.)
    const d = await restartedWith({
      BETTER_AUTH_SECRETS: `2:${s('v2')}`,
      SIGN_IN_HASH_SECRET: s('sign-in'),
    });
    expect((await sameDevice(d, tablet)('/me')).status).toBe(401);
    expect((await sameDevice(d, laptop)('/me')).status).toBe(200);
    // And with the previous sign-in secret gone, a backup code made before is no longer accepted.
    const late = new Device(d, 'late');
    await late.call('/api/auth/sign-in/email', {
      body: { email: staff.email, password: PASSWORD },
    });
    expect(
      (
        await late.call('/api/auth/two-factor/verify-backup-code', {
          body: { code: backupCodes[1] },
        })
      ).status,
    ).toBe(401);
  });
});

// M12.md section 4.9: platform-wide session revocation, over HTTP ----------------------------------

describe('AD-06 platform-wide session revocation over HTTP: every session ends on a second admin’s approval', () => {
  let api: TestApi;
  let platformId: string;

  beforeAll(async () => {
    api = await startApi({ AUTH_RATE_LIMITS: 'off' });
    platformId = await createCompany(api, 'platform', 'Platform');
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api?.close();
  }, HOOK_TIMEOUT_MS);

  async function platformAdmin(tag: string) {
    const email = nextEmail(tag);
    const { personId } = await createPerson(api, { name: tag, email, password: PASSWORD });
    await addMembership(api, platformId, personId, 'platform_admin');
    const { device } = await enrolStaff(api, email, PASSWORD);
    expect((await device.call('/me')).status).toBe(200);
    return { personId, device };
  }

  it('starts with a reason, refuses its initiator, and on approval signs out staff, tenants and both admins', async () => {
    const first = await platformAdmin('first-admin');
    const second = await platformAdmin('second-admin');
    const manager = await staffMember(api, 'manager');
    const { device: managerDevice } = await enrolStaff(api, manager.email, PASSWORD);
    const tenantPhone = '+233207500001';
    await createPerson(api, { name: 'Revoked tenant', phone: tenantPhone });
    const tenant = new Device(api.baseUrl, 'tenant-phone');
    await tenant.call('/api/auth/phone-number/send-otp', { body: { phoneNumber: tenantPhone } });
    await tenant.call('/api/auth/phone-number/verify', {
      body: {
        phoneNumber: tenantPhone,
        code: /\b(\d{6})\b/.exec(api.sms.lastTo(tenantPhone)!.body)![1]!,
      },
    });
    const everyone = [first.device, second.device, managerDevice, tenant];
    for (const device of everyone) expect((await device.call('/me')).status).toBe(200);

    // Staff of a company can't start it.
    expect(
      (await managerDevice.call('/platform/sessions/revoke-all', { body: { reason: REASON } }))
        .status,
    ).toBe(403);
    expect(
      (await first.device.call('/platform/sessions/revoke-all', { body: { reason: 'short' } }))
        .status,
    ).toBe(400);

    const started = await first.device.call('/platform/sessions/revoke-all', {
      body: { reason: REASON },
    });
    expect(started.status, JSON.stringify(started.json)).toBe(200);
    expect(started.json).toMatchObject({
      actionType: 'platform.sessions.revoke_all',
      status: 'pending',
      mode: 'two_person',
      initiatedBy: first.personId,
      payload: { reason: REASON, initiatedByName: 'first-admin' },
      mayDecide: false,
    });
    const requestId = String(started.json.id);
    const listed = await second.device.call('/platform/sessions/revocations');
    expect(listed.status).toBe(200);
    expect((listed.json as unknown as { id: string; mayDecide: boolean }[])[0]).toMatchObject({
      id: requestId,
      mayDecide: true,
    });

    const own = await first.device.call(`/platform/sessions/revocations/${requestId}/decide`, {
      body: { decision: 'approve' },
    });
    expect(own.status).toBe(403);
    for (const device of everyone) expect((await device.call('/me')).status).toBe(200);

    const approved = await second.device.call(
      `/platform/sessions/revocations/${requestId}/decide`,
      { body: { decision: 'approve' } },
    );
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    expect(approved.json).toMatchObject({ status: 'approved', closeReason: 'approved' });
    for (const device of everyone) expect((await device.call('/me')).status).toBe(401);
    expect(await owner(api, 'select count(*)::int as n from session')).toEqual([{ n: 0 }]);
    const [event] = await superuser(
      api,
      `select company_id, data from audit_event
        where action = 'auth.sessions_revoked_platform_wide' and record_id = $1`,
      [requestId],
    );
    expect(event).toMatchObject({
      company_id: platformId,
      data: { reason: REASON, initiatedBy: first.personId, sessionsEnded: 4 },
    });
  });
});
