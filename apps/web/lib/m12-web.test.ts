import { describe, expect, it } from 'vitest';
import { authProblem } from './errors';
import {
  HSTS_VALUE,
  HSTS_WITH_SUBDOMAINS_VALUE,
  hstsIncludesSubDomains,
  securityHeaders,
} from './security-headers';

// M12 web: HSTS `includeSubDomains` as a deployment setting (plan 4.2; M11 deviation 1), and the
// sign-in code reuse guard's refusal in words (plan 4.9; M11 founder decision 9).

const hsts = (env: string | undefined, setting?: string) =>
  securityHeaders(env, { hstsIncludeSubDomains: setting }).find(
    (h) => h.key === 'Strict-Transport-Security',
  )?.value ?? null;

describe('M12 4.2 HSTS includeSubDomains is a setting, off by default', () => {
  it('adds includeSubDomains in production only when HSTS_INCLUDE_SUBDOMAINS is on', () => {
    expect(hsts('production', 'on')).toBe(HSTS_WITH_SUBDOMAINS_VALUE);
    expect(HSTS_WITH_SUBDOMAINS_VALUE).toBe('max-age=31536000; includeSubDomains');
  });

  it('leaves it out when the setting is unset, empty or off', () => {
    expect(hsts('production')).toBe(HSTS_VALUE);
    expect(hsts('production', undefined)).toBe(HSTS_VALUE);
    expect(hsts('production', '')).toBe(HSTS_VALUE);
    expect(hsts('production', 'off')).toBe(HSTS_VALUE);
    expect(hstsIncludesSubDomains(undefined)).toBe(false);
  });

  it('sends no HSTS at all outside production, whatever the setting', () => {
    for (const env of ['development', 'test', undefined]) {
      expect(hsts(env, 'on')).toBeNull();
      expect(hsts(env, 'off')).toBeNull();
    }
  });

  it('never sends preload, with the setting on or off', () => {
    for (const setting of [undefined, 'off', 'on'])
      expect(hsts('production', setting)).not.toMatch(/preload/i);
  });

  it('refuses a value other than on or off, so a typo never leaves it quietly off', () => {
    for (const setting of ['true', 'yes', '1', 'ON', 'preload'])
      expect(() => securityHeaders('production', { hstsIncludeSubDomains: setting })).toThrow(
        /HSTS_INCLUDE_SUBDOMAINS/,
      );
  });

  it('keeps the other headers the same with the setting on', () => {
    const keys = (setting?: string) =>
      securityHeaders('production', { hstsIncludeSubDomains: setting }).map((h) => [
        h.key,
        h.key === 'Strict-Transport-Security' ? 'hsts' : h.value,
      ]);
    expect(keys('on')).toEqual(keys(undefined));
  });
});

describe('M12 4.9 a sign-in code used twice is refused in plain words', () => {
  it('says the code was used and to wait for the next one, not that it is wrong', () => {
    const problem = authProblem({
      status: 401,
      code: 'TOTP_CODE_REUSED',
      message: 'whatever the API says',
    });
    expect(problem.status).toBe(401);
    expect(problem.message).toBe(
      'That code has already been used. Wait for the next code in your authenticator app, then enter it.',
    );
  });
});
