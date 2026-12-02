import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * M12 plan section 4.9: `pnpm db:backup` encrypts local dumps by default and `pnpm db:restore`
 * decrypts them, with Node's own AES-256-GCM (scripts/backup-crypt.mjs), so no new tool is needed.
 * The key file is made private on first use; a dump changed anywhere, or opened with another key,
 * is refused and leaves no plaintext behind.
 */
const SCRIPT = path.resolve(import.meta.dirname, '../../../scripts/backup-crypt.mjs');
const dir = mkdtempSync(path.join(tmpdir(), 'rent-backup-crypt-'));
const keyFile = path.join(dir, 'keys', 'backup.key');

function crypt(args: string[], key = keyFile) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { PATH: process.env.PATH ?? '', HOME: dir, BACKUP_KEY_FILE: key },
    encoding: 'utf8',
  });
}

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('M12 plan 4.9 local dumps are encrypted', () => {
  const plain = path.join(dir, 'source.dump');
  const sealed = path.join(dir, 'source.dump.enc');
  const dump = Buffer.concat([Buffer.from('PGDMP'), randomBytes(2 * 1024 * 1024 + 17)]);
  writeFileSync(plain, dump);

  it('encrypts under a private key it creates, and decrypts to the exact dump', () => {
    const made = crypt(['encrypt', plain, sealed]);
    expect(made.status, made.stderr).toBe(0);
    expect(made.stderr).toContain('Created a backup key');
    expect(statSync(keyFile).mode & 0o777).toBe(0o600);
    expect(statSync(sealed).mode & 0o777).toBe(0o600);
    const bytes = readFileSync(sealed);
    expect(bytes.subarray(0, 8).toString('ascii')).toBe('RENTBK01');
    expect(bytes.includes(dump.subarray(5, 64))).toBe(false);
    expect(crypt(['is-encrypted', sealed]).status).toBe(0);
    expect(crypt(['is-encrypted', plain]).status).toBe(1);
    const back = path.join(dir, 'back.dump');
    expect(crypt(['decrypt', sealed, back]).status).toBe(0);
    expect(readFileSync(back).equals(dump)).toBe(true);
    // The same key again: no new key is made.
    expect(crypt(['encrypt', plain, path.join(dir, 'again.enc')]).stderr).toBe('');
  });

  it('refuses a dump changed in its header, body or tag, and keeps no plaintext', () => {
    const bytes = readFileSync(sealed);
    for (const at of [3, 10, 25, 4096, bytes.length - 20, bytes.length - 1]) {
      const changed = Buffer.from(bytes);
      changed[at] = changed[at]! ^ 0x01;
      const bad = path.join(dir, `bad-${at}.enc`);
      writeFileSync(bad, changed);
      const out = path.join(dir, `bad-${at}.dump`);
      const run = crypt(['decrypt', bad, out]);
      expect(run.status, `byte ${at}`).toBe(1);
      expect(existsSync(out)).toBe(false);
    }
    expect(readdirSync(dir).filter((f) => f.includes('.crypt-'))).toEqual([]);
  });

  it('refuses another key, and a missing one, by name', () => {
    const other = path.join(dir, 'other.key');
    writeFileSync(other, `${randomBytes(32).toString('base64')}\n`, { mode: 0o600 });
    const wrong = crypt(['decrypt', sealed, path.join(dir, 'wrong.dump')], other);
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain('encrypted with another backup key');
    const missing = crypt(['decrypt', sealed, path.join(dir, 'none.dump')], path.join(dir, 'nope'));
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('No backup key');
    expect(existsSync(path.join(dir, 'nope'))).toBe(false);
  });
});
