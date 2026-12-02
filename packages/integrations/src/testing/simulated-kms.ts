import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import {
  DecryptCommand,
  GenerateDataKeyCommand,
  KMSClient,
  type DecryptCommandInput,
  type GenerateDataKeyCommandInput,
} from '@aws-sdk/client-kms';
import { mockClient, type AwsClientStub } from 'aws-sdk-client-mock';

/** The commands, for tests that read what was sent (`mock.commandCalls`). */
export { DecryptCommand, GenerateDataKeyCommand } from '@aws-sdk/client-kms';

/**
 * A KMS stand-in for unit tests (M12 decision 7): a KMSClient whose GenerateDataKey and Decrypt
 * behave as AWS KMS documents them, without AWS. Each key has its own 256-bit material; a data key
 * is wrapped with AES-256-GCM under it, with the encryption context bound as AAD and the key's
 * identity inside the blob, as KMS keeps it. Decrypt refuses another key's blob when KeyId names a
 * key (IncorrectKeyException), and any changed byte or context (InvalidCiphertextException).
 *
 * Regions (M12 review S1): a simulator serves one region, and takes only key ARNs of that region.
 * Two simulators that share a `keyring` stand for two regions of one account. A multi-Region key
 * (`mrk-…`) created in one can be replicated to the other: the replica has its own ARN, with the
 * same key id and material, so either region unwraps what the other wrapped. A single-Region key
 * exists in its own region only.
 */
export interface SimulatedKms {
  readonly client: KMSClient;
  readonly mock: AwsClientStub<KMSClient>;
  readonly region: string;
  /** Material by key identity, shared between regions of one simulated account. */
  readonly keyring: Map<string, Buffer>;
  /**
   * Creates a key in this region and returns its ARN; `alias` also makes `alias/<alias>` point at
   * it. `multiRegion` makes a multi-Region primary key (`mrk-…`).
   */
  createKey(alias?: string, options?: { readonly multiRegion?: boolean }): string;
  /** Replicates another region's multi-Region key into this one; returns the replica's ARN. */
  replicate(primaryArn: string): string;
}

const ACCOUNT = '111122223333';

const kmsError = (name: string, message: string) => Object.assign(new Error(message), { name });

const canonicalContext = (context: Record<string, string> | undefined) =>
  Buffer.from(
    JSON.stringify(
      Object.keys(context ?? {})
        .sort()
        .map((k) => [k, context![k]]),
    ),
    'utf8',
  );

/** What a blob names as its key: a multi-Region key by its key id, any other key by its ARN. */
const identityOf = (arn: string) => {
  const parts = arn.split(':');
  const resource = parts[5] ?? '';
  return resource.startsWith('key/mrk-') ? `mrk:${parts[4]}:${resource.slice(4)}` : arn;
};

export function simulatedKms(
  options: { readonly region?: string; readonly keyring?: Map<string, Buffer> } = {},
): SimulatedKms {
  const region = options.region ?? 'eu-west-1';
  const keyring = options.keyring ?? new Map<string, Buffer>();
  /** This region's keys: ARN to identity. */
  const keys = new Map<string, string>();
  const aliases = new Map<string, string>();
  const client = new KMSClient({
    region,
    credentials: { accessKeyId: 'simulated', secretAccessKey: 'simulated' },
  });
  const mock = mockClient(client);

  const resolve = (keyId: string | undefined): string => {
    if (!keyId) throw kmsError('ValidationException', 'KeyId is required');
    const arn = keys.has(keyId)
      ? keyId
      : (aliases.get(keyId) ??
        (keyId.startsWith(`arn:aws:kms:${region}:`)
          ? aliases.get(keyId.replace(/^arn:aws:kms:[^:]+:\d+:/, ''))
          : undefined) ??
        (keyId.startsWith('arn:')
          ? undefined
          : [...keys.keys()].find((k) => k.endsWith(`:key/${keyId}`))));
    if (!arn) throw kmsError('NotFoundException', 'Key not found in this region');
    return arn;
  };

  mock.on(GenerateDataKeyCommand).callsFake(async (input: GenerateDataKeyCommandInput) => {
    const arn = resolve(input.KeyId);
    if (input.KeySpec !== 'AES_256')
      throw kmsError('ValidationException', 'The simulation supports AES_256 only');
    const identity = keys.get(arn)!;
    const plaintext = randomBytes(32);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', keyring.get(identity)!, iv, { authTagLength: 16 });
    cipher.setAAD(canonicalContext(input.EncryptionContext));
    const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const name = Buffer.from(identity, 'utf8');
    const header = Buffer.alloc(3);
    header.writeUInt8(1, 0);
    header.writeUInt16BE(name.length, 1);
    return {
      KeyId: arn,
      Plaintext: new Uint8Array(plaintext),
      CiphertextBlob: new Uint8Array(Buffer.concat([header, name, iv, cipher.getAuthTag(), body])),
    };
  });

  mock.on(DecryptCommand).callsFake(async (input: DecryptCommandInput) => {
    const blob = Buffer.from(input.CiphertextBlob ?? new Uint8Array());
    const invalid = () => kmsError('InvalidCiphertextException', 'The ciphertext is invalid');
    if (blob.length < 3 || blob.readUInt8(0) !== 1) throw invalid();
    const nameLength = blob.readUInt16BE(1);
    const end = 3 + nameLength;
    if (blob.length !== end + 12 + 16 + 32) throw invalid();
    const identity = blob.subarray(3, end).toString('utf8');
    // The key that wrapped it must exist in this region (a replica, for a multi-Region key).
    const local = [...keys.entries()].find(([, id]) => id === identity)?.[0];
    if (input.KeyId !== undefined && keys.get(resolve(input.KeyId)) !== identity)
      throw kmsError('IncorrectKeyException', 'The ciphertext was not encrypted under this key');
    const material = keyring.get(identity);
    if (!local || !material) throw invalid();
    const decipher = createDecipheriv('aes-256-gcm', material, blob.subarray(end, end + 12), {
      authTagLength: 16,
    });
    decipher.setAAD(canonicalContext(input.EncryptionContext));
    decipher.setAuthTag(blob.subarray(end + 12, end + 28));
    try {
      const plaintext = Buffer.concat([decipher.update(blob.subarray(end + 28)), decipher.final()]);
      return { KeyId: local, Plaintext: new Uint8Array(plaintext) };
    } catch {
      throw invalid();
    }
  });

  return {
    client,
    mock,
    region,
    keyring,
    createKey(alias?: string, options?: { readonly multiRegion?: boolean }) {
      const keyId = options?.multiRegion
        ? `mrk-${randomBytes(16).toString('hex')}`
        : crypto.randomUUID();
      const arn = `arn:aws:kms:${region}:${ACCOUNT}:key/${keyId}`;
      const identity = identityOf(arn);
      keys.set(arn, identity);
      keyring.set(identity, randomBytes(32));
      if (alias) aliases.set(`alias/${alias}`, arn);
      return arn;
    },
    replicate(primaryArn: string) {
      const identity = identityOf(primaryArn);
      if (!identity.startsWith('mrk:') || !keyring.has(identity))
        throw new Error('Only an existing multi-Region key can be replicated');
      const arn = `arn:aws:kms:${region}:${primaryArn.split(':')[4]}:${primaryArn.split(':')[5]}`;
      keys.set(arn, identity);
      return arn;
    },
  };
}
