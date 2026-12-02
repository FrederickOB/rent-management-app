import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * One-time codes are stored as an HMAC, never in plain text (CLAUDE.md section 9). The key is
 * derived from the sign-in hash secret (SIGN_IN_HASH_SECRET, M12 decision 7), so someone who can
 * read the database still cannot brute-force a 6-digit code offline.
 *
 * During a rotation the previous secret is kept too: what was stored with it (a code sent just
 * before, a backup code) still matches, while everything new is hashed with the current one.
 */
const keyOf = (secret: string): Buffer =>
  Buffer.from(hkdfSync('sha256', secret, 'rent-otp', 'one-time-code-hash', 32));

export class OtpHasher {
  private readonly key: Buffer;
  private readonly previousKey: Buffer | null;

  constructor(secret: string, previous?: string) {
    this.key = keyOf(secret);
    this.previousKey = previous ? keyOf(previous) : null;
  }

  hash(identifier: string, code: string): string {
    return OtpHasher.mac(this.key, identifier, code);
  }

  /** The stored form under the previous secret during a rotation, else null. */
  previousHash(identifier: string, code: string): string | null {
    return this.previousKey ? OtpHasher.mac(this.previousKey, identifier, code) : null;
  }

  matches(identifier: string, code: string, stored: string): boolean {
    const expected = Buffer.from(stored, 'hex');
    return [this.hash(identifier, code), this.previousHash(identifier, code)].some((hash) => {
      if (hash === null) return false;
      const candidate = Buffer.from(hash, 'hex');
      return candidate.length === expected.length && timingSafeEqual(candidate, expected);
    });
  }

  private static mac(key: Buffer, identifier: string, code: string): string {
    return createHmac('sha256', key).update(`${identifier}\u001f${code}`).digest('hex');
  }
}

/** Better Auth stores `code:attempts`; a plain code is exactly six digits before the colon. */
export const PLAIN_CODE_VALUE = /^(\d{6}):(\d+)$/;
export const HASHED_CODE_VALUE = /^([0-9a-f]{64}):(\d+)$/;
