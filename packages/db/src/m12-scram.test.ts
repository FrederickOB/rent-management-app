import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { scramSha256Verifier } from './bootstrap';

/**
 * M12 review N2: the bootstrap sends SCRAM-SHA-256 verifiers, never passwords. Checked against the
 * worked exchange in RFC 7677 section 3 (user "user", password "pencil"): a server holding only our
 * verifier signs as the RFC's server does, and accepts the RFC's client proof, as PostgreSQL does
 * when the client logs in.
 */
const RFC7677 = {
  password: 'pencil',
  salt: 'W22ZaJ0SNY7soEsUEjb6gQ==',
  iterations: 4096,
  clientFirstBare: 'n=user,r=rOprNGfwEbeRWgbNEkqO',
  serverFirst:
    'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096',
  clientFinalWithoutProof: 'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0',
  clientProof: 'dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=',
  serverSignature: '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=',
};

/** The verifier's parts, as PostgreSQL parses `SCRAM-SHA-256$<i>:<salt>$<StoredKey>:<ServerKey>`. */
function parse(verifier: string) {
  const match =
    /^SCRAM-SHA-256\$(\d+):([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+):([A-Za-z0-9+/=]+)$/.exec(verifier);
  expect(match, verifier).not.toBeNull();
  return {
    iterations: Number(match![1]),
    salt: match![2]!,
    storedKey: Buffer.from(match![3]!, 'base64'),
    serverKey: Buffer.from(match![4]!, 'base64'),
  };
}

describe('M12 review N2 SCRAM-SHA-256 verifiers computed client-side', () => {
  it('matches RFC 7677: the server signature, and the client proof verifies against StoredKey', () => {
    const verifier = scramSha256Verifier(RFC7677.password, {
      salt: Buffer.from(RFC7677.salt, 'base64'),
      iterations: RFC7677.iterations,
    });
    const parts = parse(verifier);
    expect(parts).toMatchObject({ iterations: 4096, salt: RFC7677.salt });
    const authMessage = [
      RFC7677.clientFirstBare,
      RFC7677.serverFirst,
      RFC7677.clientFinalWithoutProof,
    ].join(',');
    const serverSignature = createHmac('sha256', parts.serverKey).update(authMessage).digest();
    expect(serverSignature.toString('base64')).toBe(RFC7677.serverSignature);
    // What the server does with the client's proof: recover ClientKey, hash it, compare.
    const clientSignature = createHmac('sha256', parts.storedKey).update(authMessage).digest();
    const proof = Buffer.from(RFC7677.clientProof, 'base64');
    const clientKey = Buffer.from(proof.map((byte, i) => byte ^ clientSignature[i]!));
    expect(createHash('sha256').update(clientKey).digest().equals(parts.storedKey)).toBe(true);
  });

  it('uses 4096 iterations and a fresh 16-byte salt by default, and never holds the password', () => {
    const one = parse(scramSha256Verifier('a-b.c_d~e0123456789'));
    const two = parse(scramSha256Verifier('a-b.c_d~e0123456789'));
    expect(one.iterations).toBe(4096);
    expect(Buffer.from(one.salt, 'base64')).toHaveLength(16);
    expect(one.salt).not.toBe(two.salt);
    expect(scramSha256Verifier('a-b.c_d~e0123456789')).not.toContain('a-b.c_d~e0123456789');
  });

  it('refuses passwords outside printable ASCII, where SASLprep could change them', () => {
    expect(() => scramSha256Verifier('')).toThrow(/printable ASCII/);
    expect(() => scramSha256Verifier('pass word')).toThrow(/printable ASCII/);
    expect(() => scramSha256Verifier('tab\tpass')).toThrow(/printable ASCII/);
  });
});
