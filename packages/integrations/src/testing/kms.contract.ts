import { beforeAll, describe, expect, it } from 'vitest';
import type { KeyManagementPort } from '../kms/kms';

export interface KmsHarness {
  /** The adapter under test, configured with its master key. */
  readonly kms: KeyManagementPort;
  /** The same adapter configured with a different master key. */
  readonly other: KeyManagementPort | null;
  /**
   * The adapter after a change of master key (a new KMS_KEY_ID) that may still use the old one,
   * as a deployment is after moving keys; null where the adapter has no such thing (LocalKms).
   */
  readonly successor: KeyManagementPort | null;
}

const COMPANY = '0192c7a4-0000-7000-8000-000000000001';
const context = { companyId: COMPANY, purpose: 'field_encryption', version: '1' };

/**
 * What every key management adapter must do (M12 decision 7, plan section 6): `LocalKms`,
 * `AwsKms` against a simulated KMS in unit tests, and `AwsKms` against real KMS in staging when
 * KMS_CONTRACT_KEY_ID is set (off by default).
 */
export function kmsContract(
  adapter: string,
  makeHarness: () => KmsHarness | Promise<KmsHarness>,
): void {
  describe(`M12 decision 7 key management contract (${adapter})`, () => {
    let h: KmsHarness;
    beforeAll(async () => {
      h = await makeHarness();
    });

    it('unwraps the data key it generated, under the same context and the key id it recorded', async () => {
      const key = await h.kms.generateDataKey(context);
      expect(key.plaintext).toHaveLength(32);
      expect(key.keyId.length).toBeGreaterThan(0);
      expect(key.wrapped.length).toBeGreaterThan(0);
      expect(key.wrapped.includes(key.plaintext)).toBe(false);
      expect(
        (await h.kms.decryptDataKey(key.wrapped, context, key.keyId)).equals(key.plaintext),
      ).toBe(true);
    });

    it('does not depend on the order of the context keys', async () => {
      const key = await h.kms.generateDataKey({ a: '1', b: '2' });
      const unwrapped = await h.kms.decryptDataKey(key.wrapped, { b: '2', a: '1' }, key.keyId);
      expect(unwrapped.equals(key.plaintext)).toBe(true);
    });

    it('generates a different data key and wrapping each time', async () => {
      const [one, two] = await Promise.all([
        h.kms.generateDataKey(context),
        h.kms.generateDataKey(context),
      ]);
      expect(one.plaintext.equals(two.plaintext)).toBe(false);
      expect(one.wrapped.equals(two.wrapped)).toBe(false);
    });

    it('refuses a different encryption context', async () => {
      const key = await h.kms.generateDataKey(context);
      for (const wrong of <Record<string, string>[]>[
        { ...context, companyId: '0192c7a4-0000-7000-8000-000000000002' },
        { ...context, version: '2' },
        { companyId: COMPANY, purpose: 'field_encryption' },
        { ...context, extra: 'x' },
        {},
      ]) {
        await expect(h.kms.decryptDataKey(key.wrapped, wrong, key.keyId)).rejects.toThrow();
      }
    });

    it('refuses a context that only joins to the same text as the original', async () => {
      const key = await h.kms.generateDataKey({ a: '1&b=2' });
      await expect(
        h.kms.decryptDataKey(key.wrapped, { a: '1', b: '2' }, key.keyId),
      ).rejects.toThrow();
    });

    it('refuses a wrapped key with a byte changed, truncated or extended', async () => {
      const key = await h.kms.generateDataKey(context);
      const n = key.wrapped.length;
      for (const index of [0, 1, Math.floor(n / 2), n - 17, n - 1]) {
        const tampered = Buffer.from(key.wrapped);
        tampered[index] = (tampered[index] ?? 0) ^ 0x01;
        await expect(h.kms.decryptDataKey(tampered, context, key.keyId)).rejects.toThrow();
      }
      for (const wrapped of [
        Buffer.alloc(0),
        key.wrapped.subarray(0, n - 1),
        Buffer.concat([key.wrapped, Buffer.from([0])]),
      ]) {
        await expect(h.kms.decryptDataKey(wrapped, context, key.keyId)).rejects.toThrow();
      }
    });

    it('refuses a data key wrapped under another master key, and a recorded key id that is not its own', async ({
      skip,
    }) => {
      if (!h.other) return skip('this harness has no second master key');
      const key = await h.kms.generateDataKey(context);
      const theirs = await h.other.generateDataKey(context);
      expect(theirs.keyId).not.toBe(key.keyId);
      await expect(h.other.decryptDataKey(key.wrapped, context)).rejects.toThrow();
      await expect(h.kms.decryptDataKey(key.wrapped, context, theirs.keyId)).rejects.toThrow();
      await expect(h.kms.decryptDataKey(theirs.wrapped, context, key.keyId)).rejects.toThrow();
    });

    it('keeps data keys wrapped before a change of master key readable through their recorded key id', async ({
      skip,
    }) => {
      if (!h.successor) return skip('this adapter has one master key only');
      const before = await h.kms.generateDataKey(context);
      const after = await h.successor.generateDataKey(context);
      expect(after.keyId).not.toBe(before.keyId);
      expect(
        (await h.successor.decryptDataKey(before.wrapped, context, before.keyId)).equals(
          before.plaintext,
        ),
      ).toBe(true);
      expect(
        (await h.successor.decryptDataKey(after.wrapped, context, after.keyId)).equals(
          after.plaintext,
        ),
      ).toBe(true);
    });
  });
}
