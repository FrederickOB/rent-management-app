import { randomBytes } from 'node:crypto';
import { AwsKms } from '@rent/integrations';
import { DecryptCommand, simulatedKms } from '@rent/integrations/testing';
import { describe, expect, it } from 'vitest';
import { FieldCipher, InMemoryKeyStore } from './field-cipher';

const ctx = {
  companyId: '019a3000-0000-7000-8000-000000000002',
  table: 'tenant',
  column: 'id_number',
  rowId: 'row-1',
};

describe('M12 decision 7 field encryption on AWS KMS', () => {
  it('keeps every value readable after the master key changes, and wraps new versions under the new key', async () => {
    const sim = simulatedKms();
    const oldKey = sim.createKey('rent-field-encryption');
    const newKey = sim.createKey();
    const store = new InMemoryKeyStore();
    const blind = randomBytes(32);

    const before = new FieldCipher(
      new AwsKms({ keyId: 'alias/rent-field-encryption', client: sim.client }),
      store,
      blind,
    );
    const sealed = await before.encrypt(ctx, 'GHA-123456789-0');
    expect((await store.latest(ctx.companyId))?.kmsKeyId).toBe(oldKey);

    // A deployment after the key change: a new KMS_KEY_ID, a fresh process (no cached keys).
    const after = new FieldCipher(new AwsKms({ keyId: newKey, client: sim.client }), store, blind);
    expect(await after.decrypt(ctx, sealed)).toBe('GHA-123456789-0');
    const decrypts = sim.mock.commandCalls(DecryptCommand);
    expect(decrypts.at(-1)!.args[0].input.KeyId).toBe(oldKey);

    expect(await after.rotate(ctx.companyId)).toBe(2);
    expect((await store.get(ctx.companyId, 2))?.kmsKeyId).toBe(newKey);
    const resealed = await after.encrypt(ctx, 'GHA-987654321-0');
    expect(resealed.readUInt32BE(1)).toBe(2);
    const fresh = new FieldCipher(new AwsKms({ keyId: newKey, client: sim.client }), store, blind);
    expect(await fresh.decrypt(ctx, sealed)).toBe('GHA-123456789-0');
    expect(await fresh.decrypt(ctx, resealed)).toBe('GHA-987654321-0');
  });

  it('refuses a wrapped key whose recorded key id was changed', async () => {
    const sim = simulatedKms();
    const one = sim.createKey();
    const two = sim.createKey();
    const store = new InMemoryKeyStore();
    const cipher = new FieldCipher(
      new AwsKms({ keyId: one, client: sim.client }),
      store,
      randomBytes(32),
    );
    const sealed = await cipher.encrypt(ctx, 'GHA-123456789-0');
    const stored = (await store.latest(ctx.companyId))!;
    const forged = new InMemoryKeyStore();
    await forged.insert(ctx.companyId, { ...stored, kmsKeyId: two });
    const reader = new FieldCipher(
      new AwsKms({ keyId: one, client: sim.client }),
      forged,
      randomBytes(32),
    );
    await expect(reader.decrypt(ctx, sealed)).rejects.toThrow();
  });

  it('M12 review S1: a restore in the backup region reads values through the key’s replica', async () => {
    const primary = simulatedKms({ region: 'eu-west-1' });
    const backup = simulatedKms({ region: 'eu-west-2', keyring: primary.keyring });
    const arnA = primary.createKey(undefined, { multiRegion: true });
    const arnB = backup.replicate(arnA);
    const store = new InMemoryKeyStore();
    const blind = randomBytes(32);
    const sealed = await new FieldCipher(
      new AwsKms({ keyId: arnA, client: primary.client }),
      store,
      blind,
    ).encrypt(ctx, 'GHA-123456789-0');
    // The restored database still records the primary's ARN; the backup region's task is
    // configured with the replica.
    expect((await store.latest(ctx.companyId))?.kmsKeyId).toBe(arnA);
    const restored = new FieldCipher(
      new AwsKms({ keyId: arnB, client: backup.client }),
      store,
      blind,
    );
    expect(await restored.decrypt(ctx, sealed)).toBe('GHA-123456789-0');
  });
});
