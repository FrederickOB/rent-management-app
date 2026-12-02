import { DecryptCommand, GenerateDataKeyCommand, KMSClient } from '@aws-sdk/client-kms';
import type { DataKey, KeyManagementPort } from './kms';

export interface AwsKmsOptions {
  /** The customer-managed key new data keys are generated under: its ARN, key id or alias. */
  readonly keyId: string;
  /** The key's region; by default the one in the key's ARN, else the SDK's (AWS_REGION). */
  readonly region?: string;
  /** A client of one's own (tests pass a mocked one); credentials come from the task role. */
  readonly client?: KMSClient;
}

const DATA_KEY_BYTES = 32;

/** The region named in a KMS key or alias ARN, or undefined for a bare key id or alias name. */
export function regionOfKeyArn(keyId: string): string | undefined {
  const parts = keyId.split(':');
  return parts[0] === 'arn' && parts[2] === 'kms' && parts[3] ? parts[3] : undefined;
}

/**
 * M12 review S1: the key id to name in a Decrypt from `region`. A multi-Region key (`key/mrk-…`)
 * has the same key id, account and material in every region it is replicated to, only its ARN's
 * region differs; data wrapped in the primary region is unwrapped by the replica in the backup
 * region. So a recorded multi-Region ARN of another region is named in `region` instead. Nothing
 * else is ever rewritten: a single-Region key, an alias, or another key id stays as recorded, and
 * KMS refuses a blob that key did not wrap.
 */
export function keyIdInRegion(keyId: string, region: string | undefined): string {
  const parts = keyId.split(':');
  if (
    region === undefined ||
    parts.length !== 6 ||
    parts[0] !== 'arn' ||
    parts[2] !== 'kms' ||
    !/^key\/mrk-[0-9a-f]{32}$/.test(parts[5] ?? '') ||
    parts[3] === region
  )
    return keyId;
  return [parts[0], parts[1], parts[2], region, parts[4], parts[5]].join(':');
}

/**
 * AWS KMS (M12 decision 7, plan section 4.5). Envelope encryption: KMS generates a 256-bit data
 * key and returns it with a copy wrapped under the customer-managed key; only the wrapped copy is
 * stored. The encryption context (company, purpose and key version) is bound to the wrapped key
 * as `LocalKms` binds it as AAD, so a key unwraps only under the context it was made for.
 *
 * The key id recorded with each wrapped key is the key's ARN as KMS reports it, and every unwrap
 * names it: yearly rotation keeps the ARN (KMS keeps the older key material), and after a move to
 * a new key the old one still unwraps what it wrapped while the task role may use it. Errors are
 * the SDK's, which carry no key material.
 */
export class AwsKms implements KeyManagementPort {
  readonly keyId: string;
  private readonly client: KMSClient;

  constructor(options: AwsKmsOptions) {
    if (!options.keyId) throw new Error('KMS_KEY_ID is not set');
    this.keyId = options.keyId;
    const region = options.region ?? regionOfKeyArn(options.keyId);
    this.client = options.client ?? new KMSClient(region ? { region } : {});
  }

  async generateDataKey(context: Record<string, string>): Promise<DataKey> {
    const result = await this.client.send(
      new GenerateDataKeyCommand({
        KeyId: this.keyId,
        KeySpec: 'AES_256',
        EncryptionContext: { ...context },
      }),
    );
    if (!result.Plaintext || !result.CiphertextBlob || !result.KeyId)
      throw new Error('AWS KMS returned an incomplete data key');
    const plaintext = Buffer.from(result.Plaintext);
    if (plaintext.length !== DATA_KEY_BYTES)
      throw new Error('AWS KMS returned a data key of the wrong length');
    return { plaintext, wrapped: Buffer.from(result.CiphertextBlob), keyId: result.KeyId };
  }

  async decryptDataKey(
    wrapped: Buffer,
    context: Record<string, string>,
    keyId?: string,
  ): Promise<Buffer> {
    if (wrapped.length === 0) throw new Error('The wrapped data key is empty');
    const result = await this.client.send(
      new DecryptCommand({
        CiphertextBlob: wrapped,
        EncryptionContext: { ...context },
        // KMS refuses (IncorrectKeyException) a blob that another key wrapped. A multi-Region key
        // is named in this client's own region (the replica after a restore in the backup region).
        KeyId: keyIdInRegion(keyId ?? this.keyId, await this.client.config.region()),
      }),
    );
    if (!result.Plaintext) throw new Error('AWS KMS returned no data key');
    const plaintext = Buffer.from(result.Plaintext);
    if (plaintext.length !== DATA_KEY_BYTES)
      throw new Error('AWS KMS returned a data key of the wrong length');
    return plaintext;
  }
}
