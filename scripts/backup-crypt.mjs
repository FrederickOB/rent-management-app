#!/usr/bin/env node
// Encrypts and decrypts local database dumps (M12, plan section 4.9; docs/runbooks/backup-restore.md).
//
//   node scripts/backup-crypt.mjs encrypt IN OUT    AES-256-GCM, with the backup key
//   node scripts/backup-crypt.mjs decrypt IN OUT    checks the key and the tag before keeping OUT
//   node scripts/backup-crypt.mjs is-encrypted FILE exit 0 if FILE is an encrypted dump, 1 if not
//   node scripts/backup-crypt.mjs key-path          prints where the key is kept
//
// Node's own crypto, so there is no new system dependency. The key is 32 random bytes, base64, in
// BACKUP_KEY_FILE or by default ~/.config/rent-platform/backup.key (outside the repository and
// outside backups/), created with mode 0600 the first time a dump is encrypted. Without it, no
// dump it encrypted can be read: keep a copy where you keep other secrets.
//
// Format: "RENTBK01", the key's fingerprint (the first 8 bytes of its SHA-256), a 12-byte IV, the
// ciphertext, and GCM's 16-byte tag. The 28-byte header is authenticated as AAD, so a changed
// byte anywhere fails the tag. The plaintext is written only once the tag has checked out.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('RENTBK01', 'ascii');
const FINGERPRINT_BYTES = 8;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + FINGERPRINT_BYTES + IV_BYTES;

function keyPath() {
  if (process.env.BACKUP_KEY_FILE) return path.resolve(process.env.BACKUP_KEY_FILE);
  const config = process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config');
  return path.join(config, 'rent-platform', 'backup.key');
}

function readKey({ create }) {
  const file = keyPath();
  if (!existsSync(file)) {
    if (!create)
      fail(`No backup key at ${file}. Set BACKUP_KEY_FILE to the key the dump was made with.`);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, `${randomBytes(32).toString('base64')}\n`, { mode: 0o600, flag: 'wx' });
    chmodSync(file, 0o600);
    process.stderr.write(
      `Created a backup key at ${file}. Keep a copy somewhere safe: without it these dumps cannot be read.\n`,
    );
  }
  const key = Buffer.from(readFileSync(file, 'utf8').trim(), 'base64');
  if (key.length !== 32) fail(`The backup key at ${file} is not 32 bytes, base64-encoded.`);
  return key;
}

const fingerprintOf = (key) =>
  createHash('sha256').update(key).digest().subarray(0, FINGERPRINT_BYTES);

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function headerOf(file) {
  if (statSync(file).size < HEADER_BYTES + TAG_BYTES) return null;
  const fd = openSync(file, 'r');
  try {
    const header = Buffer.alloc(HEADER_BYTES);
    readSync(fd, header, 0, HEADER_BYTES, 0);
    return header.subarray(0, MAGIC.length).equals(MAGIC) ? header : null;
  } finally {
    closeSync(fd);
  }
}

async function encrypt(input, output) {
  const key = readKey({ create: true });
  const iv = randomBytes(IV_BYTES);
  const header = Buffer.concat([MAGIC, fingerprintOf(key), iv]);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(header);
  const partial = `${output}.crypt-${process.pid}`;
  try {
    const out = createWriteStream(partial, { mode: 0o600 });
    out.write(header);
    await pipeline(createReadStream(input), cipher, out, { end: false });
    await new Promise((resolve, reject) =>
      out.end(cipher.getAuthTag(), (e) => (e ? reject(e) : resolve())),
    );
    renameSync(partial, output);
  } finally {
    rmSync(partial, { force: true });
  }
}

async function decrypt(input, output) {
  const header = headerOf(input);
  if (!header) fail(`${input} is not an encrypted dump.`);
  const key = readKey({ create: false });
  if (!header.subarray(MAGIC.length, MAGIC.length + FINGERPRINT_BYTES).equals(fingerprintOf(key)))
    fail(`${input} was encrypted with another backup key than ${keyPath()}.`);
  const size = statSync(input).size;
  const tag = Buffer.alloc(TAG_BYTES);
  const fd = openSync(input, 'r');
  try {
    readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    closeSync(fd);
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    header.subarray(MAGIC.length + FINGERPRINT_BYTES),
    {
      authTagLength: TAG_BYTES,
    },
  );
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const partial = `${output}.crypt-${process.pid}`;
  let ok = false;
  try {
    await pipeline(
      createReadStream(input, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }),
      decipher,
      createWriteStream(partial, { mode: 0o600 }),
    );
    renameSync(partial, output);
    ok = true;
  } catch {
    // The tag did not check out (or the file could not be read): the plaintext is not kept.
  } finally {
    rmSync(partial, { force: true });
  }
  if (!ok) fail(`${input} did not decrypt: it was changed or damaged. Nothing was restored.`);
}

const [command, a, b] = process.argv.slice(2);
switch (command) {
  case 'encrypt':
    if (!a || !b) fail('usage: backup-crypt.mjs encrypt IN OUT');
    await encrypt(a, b);
    break;
  case 'decrypt':
    if (!a || !b) fail('usage: backup-crypt.mjs decrypt IN OUT');
    await decrypt(a, b);
    break;
  case 'is-encrypted':
    if (!a) fail('usage: backup-crypt.mjs is-encrypted FILE');
    process.exit(existsSync(a) && headerOf(a) ? 0 : 1);
    break;
  case 'key-path':
    process.stdout.write(`${keyPath()}\n`);
    break;
  default:
    fail('usage: backup-crypt.mjs encrypt|decrypt|is-encrypted|key-path ...');
}
