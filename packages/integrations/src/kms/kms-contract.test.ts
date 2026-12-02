import { randomBytes } from 'node:crypto';
import { DecryptCommand, GenerateDataKeyCommand } from '@aws-sdk/client-kms';
import { describe, expect, it } from 'vitest';
import { kmsContract, simulatedKms } from '../testing';
import { AwsKms, keyIdInRegion, regionOfKeyArn } from './aws-kms';
import { LocalKms } from './kms';

const masterKey = () => randomBytes(32).toString('base64');

kmsContract('LocalKms', () => ({
  kms: new LocalKms(masterKey()),
  other: new LocalKms(masterKey(), 'local-kms-other'),
  successor: null,
}));

kmsContract('AwsKms against a simulated KMS', () => {
  const sim = simulatedKms();
  sim.createKey('rent-field-encryption');
  const second = sim.createKey();
  return {
    kms: new AwsKms({ keyId: 'alias/rent-field-encryption', client: sim.client }),
    other: new AwsKms({ keyId: second, client: sim.client }),
    // A new KMS_KEY_ID after a key change; the role may still use the first key.
    successor: new AwsKms({ keyId: second, client: sim.client }),
  };
});

/**
 * The same contract against real AWS KMS in staging (plan section 6), off by default: set
 * KMS_CONTRACT_KEY_ID (and optionally KMS_CONTRACT_OTHER_KEY_ID, a second key the credentials may
 * use) with AWS credentials in the environment.
 */
const realKey = process.env.KMS_CONTRACT_KEY_ID;
const realOther = process.env.KMS_CONTRACT_OTHER_KEY_ID;
if (realKey) {
  kmsContract('AwsKms against real AWS KMS', () => ({
    kms: new AwsKms({ keyId: realKey }),
    other: realOther ? new AwsKms({ keyId: realOther }) : null,
    successor: realOther ? new AwsKms({ keyId: realOther }) : null,
  }));
}

describe('M12 decision 7 AwsKms requests', () => {
  it('asks KMS for an AES-256 data key under the configured key and the exact encryption context', async () => {
    const sim = simulatedKms();
    const arn = sim.createKey('rent-field-encryption');
    const kms = new AwsKms({ keyId: 'alias/rent-field-encryption', client: sim.client });
    const context = { companyId: 'c-1', purpose: 'field_encryption', version: '3' };
    const key = await kms.generateDataKey(context);
    // The key id recorded is the key's ARN, not the alias, so moving the alias never orphans it.
    expect(key.keyId).toBe(arn);
    const [generate] = sim.mock.commandCalls(GenerateDataKeyCommand);
    expect(generate!.args[0].input).toEqual({
      KeyId: 'alias/rent-field-encryption',
      KeySpec: 'AES_256',
      EncryptionContext: context,
    });

    await kms.decryptDataKey(key.wrapped, context, key.keyId);
    const [decrypt] = sim.mock.commandCalls(DecryptCommand);
    expect(decrypt!.args[0].input).toMatchObject({ KeyId: arn, EncryptionContext: context });
    expect(Buffer.from(decrypt!.args[0].input.CiphertextBlob!).equals(key.wrapped)).toBe(true);
  });

  it('names its own key when no key id was recorded, and refuses an empty wrapped key before calling KMS', async () => {
    const sim = simulatedKms();
    const arn = sim.createKey();
    const kms = new AwsKms({ keyId: arn, client: sim.client });
    const key = await kms.generateDataKey({ a: '1' });
    expect((await kms.decryptDataKey(key.wrapped, { a: '1' })).equals(key.plaintext)).toBe(true);
    expect(sim.mock.commandCalls(DecryptCommand)[0]!.args[0].input.KeyId).toBe(arn);
    await expect(kms.decryptDataKey(Buffer.alloc(0), { a: '1' })).rejects.toThrow(/empty/);
    expect(sim.mock.commandCalls(DecryptCommand)).toHaveLength(1);
  });

  it('refuses an incomplete or wrong-sized answer from KMS', async () => {
    const sim = simulatedKms();
    const arn = sim.createKey();
    const kms = new AwsKms({ keyId: arn, client: sim.client });
    sim.mock.on(GenerateDataKeyCommand).resolves({ KeyId: arn, Plaintext: new Uint8Array(32) });
    await expect(kms.generateDataKey({})).rejects.toThrow(/incomplete/);
    sim.mock.on(GenerateDataKeyCommand).resolves({
      KeyId: arn,
      Plaintext: new Uint8Array(16),
      CiphertextBlob: new Uint8Array(64),
    });
    await expect(kms.generateDataKey({})).rejects.toThrow(/wrong length/);
    sim.mock.on(DecryptCommand).resolves({ KeyId: arn, Plaintext: new Uint8Array(31) });
    await expect(kms.decryptDataKey(Buffer.alloc(80, 1), {})).rejects.toThrow(/wrong length/);
  });

  it('takes its region from the key ARN, and needs a key id', () => {
    expect(regionOfKeyArn('arn:aws:kms:eu-west-1:111122223333:key/abc')).toBe('eu-west-1');
    expect(regionOfKeyArn('arn:aws:kms:af-south-1:111122223333:alias/rent')).toBe('af-south-1');
    expect(regionOfKeyArn('alias/rent')).toBeUndefined();
    expect(regionOfKeyArn('1234abcd-12ab-34cd-56ef-1234567890ab')).toBeUndefined();
    expect(() => new AwsKms({ keyId: '' })).toThrow(/KMS_KEY_ID/);
  });
});

describe('M12 decision 7 LocalKms checks the recorded key id', () => {
  it('unwraps with its own key id and refuses another', async () => {
    const kms = new LocalKms(masterKey(), 'local-kms-v1');
    const key = await kms.generateDataKey({ a: '1' });
    expect((await kms.decryptDataKey(key.wrapped, { a: '1' }, 'local-kms-v1')).length).toBe(32);
    await expect(kms.decryptDataKey(key.wrapped, { a: '1' }, 'local-kms-v2')).rejects.toThrow(
      /another master key/,
    );
  });
});

describe('M12 review S1 a multi-Region key unwraps in the backup region through its replica', () => {
  const context = { companyId: 'c-1', purpose: 'field_encryption', version: '1' };
  const twoRegions = () => {
    const primary = simulatedKms({ region: 'eu-west-1' });
    const backup = simulatedKms({ region: 'eu-west-2', keyring: primary.keyring });
    return { primary, backup };
  };

  it('unwraps data wrapped in the primary region through the replica, and the other way round', async () => {
    const { primary, backup } = twoRegions();
    const arnA = primary.createKey(undefined, { multiRegion: true });
    const arnB = backup.replicate(arnA);
    expect(arnB).toBe(arnA.replace(':eu-west-1:', ':eu-west-2:'));
    const inA = new AwsKms({ keyId: arnA, client: primary.client });
    const inB = new AwsKms({ keyId: arnB, client: backup.client });
    const key = await inA.generateDataKey(context);
    expect(key.keyId).toBe(arnA);
    // The recorded key id is the primary's ARN; the backup region names its own replica.
    expect((await inB.decryptDataKey(key.wrapped, context, key.keyId)).equals(key.plaintext)).toBe(
      true,
    );
    expect(backup.mock.commandCalls(DecryptCommand)[0]!.args[0].input.KeyId).toBe(arnB);
    const back = await inB.generateDataKey(context);
    expect(
      (await inA.decryptDataKey(back.wrapped, context, back.keyId)).equals(back.plaintext),
    ).toBe(true);
  });

  it('never accepts another key: a single-Region key or another multi-Region key is refused', async () => {
    const { primary, backup } = twoRegions();
    const single = primary.createKey();
    const one = primary.createKey(undefined, { multiRegion: true });
    const other = primary.createKey(undefined, { multiRegion: true });
    backup.replicate(one);
    backup.replicate(other);
    const inB = new AwsKms({ keyId: backup.replicate(one), client: backup.client });
    const bySingle = await new AwsKms({ keyId: single, client: primary.client }).generateDataKey(
      context,
    );
    // A single-Region key is not in the backup region, and its ARN is never rewritten.
    await expect(inB.decryptDataKey(bySingle.wrapped, context, bySingle.keyId)).rejects.toThrow();
    const byOne = await new AwsKms({ keyId: one, client: primary.client }).generateDataKey(context);
    await expect(inB.decryptDataKey(byOne.wrapped, context, other)).rejects.toThrow(
      /not encrypted under this key/,
    );
    await expect(
      inB.decryptDataKey(byOne.wrapped, { ...context, version: '2' }, byOne.keyId),
    ).rejects.toThrow();
  });

  it('rewrites only a multi-Region key ARN of another region, and only its region', () => {
    const mrk = 'arn:aws:kms:eu-west-1:111122223333:key/mrk-1234abcd12ab34cd56ef1234567890ab';
    expect(keyIdInRegion(mrk, 'eu-west-2')).toBe(mrk.replace(':eu-west-1:', ':eu-west-2:'));
    expect(keyIdInRegion(mrk, 'eu-west-1')).toBe(mrk);
    expect(keyIdInRegion(mrk, undefined)).toBe(mrk);
    for (const unchanged of [
      'arn:aws:kms:eu-west-1:111122223333:key/1234abcd-12ab-34cd-56ef-1234567890ab',
      'arn:aws:kms:eu-west-1:111122223333:alias/rent-field-encryption',
      'mrk-1234abcd12ab34cd56ef1234567890ab',
      'alias/rent-field-encryption',
      'arn:aws:kms:eu-west-1:111122223333:key/mrk-not-hex',
    ])
      expect(keyIdInRegion(unchanged, 'eu-west-2')).toBe(unchanged);
  });
});
