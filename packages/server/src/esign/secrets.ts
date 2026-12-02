import {
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import { linkCodeKeysOf, type AppConfig } from '../core/config';

/**
 * Tokens, codes and keyed hashes for signing (CLAUDE.md section 9). A link carries 256 random
 * bits and only their SHA-256 is stored. A one-time code is stored as an HMAC, keyed from the
 * server secret, so reading the database is not enough to try codes offline. Phones, emails and
 * IP addresses that rate limits count are kept only as keyed hashes too.
 */

/** 32 random bytes, base64url: 43 characters. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const newToken = (): string => randomBytes(32).toString('base64url');

export const tokenHash = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

/** Six digits, uniformly random. */
export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');

export const sha256Text = (text: string): string =>
  createHash('sha256').update(text, 'utf8').digest('hex');

const signingKeyOf = (secret: string): Buffer =>
  Buffer.from(hkdfSync('sha256', secret, 'rent-esign', 'signing-code-hash', 32));

/**
 * Keyed from LINK_CODE_SECRET (M12 decision 7; `linkCodeKeysOf`). During a rotation the previous
 * secret still matches a code sent before it; every new hash uses the current one.
 */
export class SigningHasher {
  private readonly key: Buffer;
  private readonly previousKey: Buffer | null;

  constructor(secret: string, previous?: string) {
    this.key = signingKeyOf(secret);
    this.previousKey = previous ? signingKeyOf(previous) : null;
  }

  /** The hasher a service uses: LINK_CODE_SECRET and, during a rotation, the previous one. */
  static forConfig(config: AppConfig): SigningHasher {
    const keys = linkCodeKeysOf(config);
    return new SigningHasher(keys.current, keys.previous);
  }

  private mac(...parts: string[]): string {
    return SigningHasher.macWith(this.key, parts);
  }

  private static macWith(key: Buffer, parts: readonly string[]): string {
    return createHmac('sha256', key).update(parts.join('\u001f')).digest('hex');
  }

  /** The stored form of a code, bound to its challenge. */
  code(challengeId: string, code: string): string {
    return this.mac('code', challengeId, code);
  }

  codeMatches(challengeId: string, code: string, stored: string): boolean {
    const expected = Buffer.from(stored, 'hex');
    return [this.key, this.previousKey].some((key) => {
      if (!key) return false;
      const candidate = Buffer.from(SigningHasher.macWith(key, ['code', challengeId, code]), 'hex');
      return candidate.length === expected.length && timingSafeEqual(candidate, expected);
    });
  }

  /** A phone number or email, for the per-destination send limit. */
  destination(address: string): string {
    return this.mac('destination', address.trim().toLowerCase());
  }

  /** An IP address, for the per-address limits. */
  address(ip: string): string {
    return this.mac('ip', ip.trim().toLowerCase());
  }
}
