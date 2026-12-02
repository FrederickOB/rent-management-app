import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { crc32, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { storedAsIs, zipArchive, zipStream, type ZipEntry } from './zip';

/**
 * Reads an archive from its central directory as an unzip tool does, zip64 records included
 * (APPNOTE 4.3.14 to 4.3.15 and 4.5.3): the end record's 0xFFFF and 0xFFFFFFFF fields send the
 * reader to the zip64 end record, and a directory entry's to its zip64 extra field.
 */
function unzip(file: Buffer): { name: string; bytes: Buffer }[] {
  let end = file.length - 22;
  while (end >= 0 && file.readUInt32LE(end) !== 0x06054b50) end -= 1;
  let count = file.readUInt16LE(end + 10);
  let at = file.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) {
    expect(file.readUInt32LE(end - 20)).toBe(0x07064b50);
    const record = Number(file.readBigUInt64LE(end - 20 + 8));
    expect(file.readUInt32LE(record)).toBe(0x06064b50);
    count = Number(file.readBigUInt64LE(record + 32));
    at = Number(file.readBigUInt64LE(record + 48));
  }
  const out: { name: string; bytes: Buffer }[] = [];
  for (let i = 0; i < count; i += 1) {
    expect(file.readUInt32LE(at)).toBe(0x02014b50);
    const method = file.readUInt16LE(at + 10);
    const crc = file.readUInt32LE(at + 16);
    const size = file.readUInt32LE(at + 20);
    const nameLength = file.readUInt16LE(at + 28);
    const extraLength = file.readUInt16LE(at + 30);
    let local = file.readUInt32LE(at + 42);
    if (local === 0xffffffff) {
      const extra = at + 46 + nameLength;
      expect(file.readUInt16LE(extra)).toBe(0x0001);
      local = Number(file.readBigUInt64LE(extra + 4));
    }
    const name = file.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    expect(file.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    const data = file.subarray(start, start + size);
    const bytes = method === 8 ? inflateRawSync(data) : Buffer.from(data);
    expect(crc32(bytes)).toBe(crc);
    out.push({ name, bytes });
    at += 46 + nameLength + extraLength;
  }
  return out;
}

async function collect(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function* each(entries: readonly ZipEntry[]) {
  for (const e of entries) yield e;
}

/** Python's zipfile, an independent reader, where python3 is installed (macOS and CI). */
function pythonReads(archive: Buffer): { names: string[]; ok: boolean } | null {
  const which = spawnSync('python3', ['--version']);
  if (which.status !== 0) return null;
  const dir = mkdtempSync(path.join(tmpdir(), 'rent-zip-'));
  try {
    const file = path.join(dir, 'archive.zip');
    writeFileSync(file, archive);
    const script =
      'import json, sys, zipfile\n' +
      'z = zipfile.ZipFile(sys.argv[1])\n' +
      'print(json.dumps({"names": z.namelist(), "ok": z.testzip() is None}))\n';
    const run = spawnSync('python3', ['-I', '-c', script, file], { encoding: 'utf8' });
    expect(run.status, run.stderr).toBe(0);
    return JSON.parse(run.stdout) as { names: string[]; ok: boolean };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const entries: ZipEntry[] = [
  { name: 'leases/ACC-LEG-B2-04-signed.pdf', bytes: Buffer.from('%PDF-1.4\n%%EOF\n') },
  { name: 'photos-and-recordings/repair-001.jpg', bytes: randomBytes(5000) },
  { name: 'personal-data.xlsx', bytes: Buffer.from('Profile\nName,Ama\n'.repeat(300)) },
];

describe('M12 plan 4.6 the export archive is streamed', () => {
  it('streams exactly the bytes the in-memory archive holds', async () => {
    const streamed = await collect(zipStream(each(entries)));
    expect(streamed.equals(zipArchive(entries))).toBe(true);
    expect(unzip(streamed).map((e) => e.name)).toEqual(entries.map((e) => e.name));
  });

  it('reads one entry at a time, only as the stream is consumed', async () => {
    const size = 256 * 1024;
    let produced = 0;
    async function* lazy() {
      for (let i = 0; i < 40; i += 1) {
        produced += 1;
        yield { name: `f-${i}.bin`, bytes: randomBytes(size) };
      }
    }
    let read = 0;
    let mostAhead = 0;
    for await (const chunk of zipStream(lazy())) {
      read += (chunk as Buffer).length;
      mostAhead = Math.max(mostAhead, produced * size - read);
    }
    expect(produced).toBe(40);
    // Never more than a couple of entries produced ahead of what was read.
    expect(mostAhead).toBeLessThanOrEqual(3 * size);
  });

  it('fails the stream when a file cannot be read, so the upload is aborted', async () => {
    async function* failing() {
      yield entries[0]!;
      throw new Error('scan pending');
    }
    await expect(collect(zipStream(failing()))).rejects.toThrow('scan pending');
  });

  it('switches to zip64 records past the classic limits, readable by zip tools', async () => {
    // A small limit stands in for 4 GiB, so the zip64 records are written for a small archive.
    const archive = await collect(zipStream(each(entries), { zip64Above: 100 }));
    expect(archive.equals(zipArchive(entries, { zip64Above: 100 }))).toBe(true);
    expect(archive.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06]))).toBe(true);
    const read = unzip(archive);
    expect(read.map((e) => e.name)).toEqual(entries.map((e) => e.name));
    read.forEach((e, i) => expect(e.bytes.equals(entries[i]!.bytes)).toBe(true));
    const python = pythonReads(archive);
    if (python) expect(python).toEqual({ names: entries.map((e) => e.name), ok: true });
    // Below the limit the archive stays classic.
    expect(zipArchive(entries).includes(Buffer.from([0x50, 0x4b, 0x06, 0x06]))).toBe(false);
    // Python starts as a process of its own.
  }, 60_000);

  it('M12 review N4: stores photos, recordings and PDFs as they are, and deflates the workbook and text', async () => {
    // Compressible bytes under media names: still stored (method 0), never deflated.
    const zeros = Buffer.alloc(64 * 1024);
    const files: ZipEntry[] = [
      { name: 'photos-and-recordings/repair-001.jpg', bytes: zeros },
      { name: 'photos-and-recordings/voice-001.m4a', bytes: zeros },
      { name: 'photos-and-recordings/video-001.MP4', bytes: zeros },
      { name: 'leases/lease.pdf', bytes: zeros },
      { name: 'personal-data.xlsx', bytes: zeros },
      { name: 'notes.txt', bytes: zeros },
    ];
    const archive = await collect(zipStream(each(files)));
    expect(archive.equals(zipArchive(files))).toBe(true);
    const methods = new Map<string, number>();
    let end = archive.length - 22;
    while (archive.readUInt32LE(end) !== 0x06054b50) end -= 1;
    let at = archive.readUInt32LE(end + 16);
    for (let i = 0; i < files.length; i += 1) {
      const nameLength = archive.readUInt16LE(at + 28);
      const name = archive.subarray(at + 46, at + 46 + nameLength).toString('utf8');
      methods.set(name, archive.readUInt16LE(at + 10));
      at += 46 + nameLength + archive.readUInt16LE(at + 30);
    }
    expect(Object.fromEntries(methods)).toEqual({
      'photos-and-recordings/repair-001.jpg': 0,
      'photos-and-recordings/voice-001.m4a': 0,
      'photos-and-recordings/video-001.MP4': 0,
      'leases/lease.pdf': 0,
      'personal-data.xlsx': 8,
      'notes.txt': 8,
    });
    expect(unzip(archive).every((e, i) => e.bytes.equals(files[i]!.bytes))).toBe(true);
    expect(storedAsIs('receipts/receipt-000001.pdf')).toBe(true);
    expect(storedAsIs('personal-data.xlsx')).toBe(false);
  });
});
