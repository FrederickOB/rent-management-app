import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { crc32, deflateRaw, deflateRawSync } from 'node:zlib';

const deflateRawAsync = promisify(deflateRaw);

/**
 * M12 review N4: files already compressed by their format (photos, videos, voice notes, PDFs) are
 * stored as they are; deflating them gains nothing and holds the worker's event loop. Everything
 * else (the workbook, text) is deflated, and zipStream deflates off the event loop.
 */
const ALREADY_COMPRESSED =
  /\.(jpe?g|png|gif|webp|heic|heif|avif|mp4|m4v|mov|webm|3gp|m4a|mp3|aac|ogg|oga|opus|amr|wav|pdf)$/i;
export const storedAsIs = (name: string) => ALREADY_COMPRESSED.test(name);

/** A file in the archive: a plain relative name (no folders above it) and its bytes. */
export interface ZipEntry {
  readonly name: string;
  readonly bytes: Buffer;
}

const LOCAL_HEADER = 0x04034b50;
const DIRECTORY_ENTRY = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const ZIP64_END_OF_DIRECTORY = 0x06064b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EXTRA = 0x0001;
const DEFLATED = 8;
const STORED = 0;
/** Bit 11: the name is UTF-8. */
const UTF8_FLAG = 0x0800;
const VERSION = 20;
/** The version a reader needs for zip64 fields (APPNOTE 4.4.3). */
const VERSION_ZIP64 = 45;
const MAX_32 = 0xffffffff;
const MAX_16 = 0xffff;

/** 1980-01-01 00:00, the format's earliest date: entries carry no time, so the bytes repeat. */
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;

export interface ZipOptions {
  /**
   * Offsets and counts above this use zip64 records (APPNOTE 4.5). The format's own limits
   * (4 GiB, 65,535 entries) in use; tests pass a small value to exercise the zip64 records.
   */
  readonly zip64Above?: number;
}

/**
 * Writes a ZIP archive (PKWARE APPNOTE) one entry at a time, each deflated unless that makes it
 * larger. Only one entry's bytes are held at once, so an archive of any size can be streamed
 * (M12 plan section 4.6): past 4 GiB of offsets, or 65,535 entries, the directory switches to
 * zip64 records. A single entry stays under 4 GiB (a stored file is at most tens of MB).
 */
export class ZipWriter {
  private readonly names = new Set<string>();
  private readonly directory: Buffer[] = [];
  private offset = 0;
  private count = 0;
  private readonly limit: number;

  constructor(options: ZipOptions = {}) {
    this.limit = Math.min(options.zip64Above ?? MAX_32, MAX_32 - 1);
  }

  /** The bytes of one entry: its local header, name and data. */
  add(entry: ZipEntry): Buffer[] {
    this.check(entry);
    return this.write(entry, storedAsIs(entry.name) ? null : deflateRawSync(entry.bytes));
  }

  /** As `add`, deflating off the event loop (zlib's thread pool). */
  async addAsync(entry: ZipEntry): Promise<Buffer[]> {
    this.check(entry);
    return this.write(entry, storedAsIs(entry.name) ? null : await deflateRawAsync(entry.bytes));
  }

  private check(entry: ZipEntry): void {
    if (!entry.name || entry.name.startsWith('/') || entry.name.split('/').includes('..'))
      throw new Error('A zip entry needs a plain relative name');
    if (this.names.has(entry.name)) throw new Error('Each zip entry needs its own name');
  }

  private write(entry: ZipEntry, deflated: Buffer | null): Buffer[] {
    this.names.add(entry.name);
    const name = Buffer.from(entry.name, 'utf8');
    const data = deflated !== null && deflated.length < entry.bytes.length ? deflated : entry.bytes;
    const stored = data === entry.bytes;
    const crc = crc32(entry.bytes);
    if (data.length >= MAX_32 || entry.bytes.length >= MAX_32)
      throw new Error('A zip entry must be under 4 GiB');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_HEADER, 0);
    local.writeUInt16LE(VERSION, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(stored ? STORED : DEFLATED, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(entry.bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    // The directory entry: a zip64 extra field holds the offset once it no longer fits.
    const far = this.offset > this.limit;
    const extra = far ? Buffer.alloc(12) : Buffer.alloc(0);
    if (far) {
      extra.writeUInt16LE(ZIP64_EXTRA, 0);
      extra.writeUInt16LE(8, 2);
      extra.writeBigUInt64LE(BigInt(this.offset), 4);
    }
    const central = Buffer.alloc(46);
    central.writeUInt32LE(DIRECTORY_ENTRY, 0);
    central.writeUInt16LE(far ? VERSION_ZIP64 : VERSION, 4);
    central.writeUInt16LE(far ? VERSION_ZIP64 : VERSION, 6);
    central.writeUInt16LE(UTF8_FLAG, 8);
    central.writeUInt16LE(stored ? STORED : DEFLATED, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(entry.bytes.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    // Comment, disk, internal and external attributes: none.
    central.writeUInt32LE(far ? MAX_32 : this.offset, 42);
    this.directory.push(central, name, extra);
    this.offset += local.length + name.length + data.length;
    this.count += 1;
    return [local, name, data];
  }

  /** The central directory and its end records. */
  finish(): Buffer[] {
    const directory = Buffer.concat(this.directory);
    const start = this.offset;
    const zip64 = this.count > Math.min(MAX_16 - 1, this.limit) || start > this.limit;
    const out: Buffer[] = [directory];
    if (zip64) {
      const record = Buffer.alloc(56);
      record.writeUInt32LE(ZIP64_END_OF_DIRECTORY, 0);
      // The size of the rest of the record.
      record.writeBigUInt64LE(44n, 4);
      record.writeUInt16LE(VERSION_ZIP64, 12);
      record.writeUInt16LE(VERSION_ZIP64, 14);
      // This disk, and the disk the directory starts on: 0.
      record.writeBigUInt64LE(BigInt(this.count), 24);
      record.writeBigUInt64LE(BigInt(this.count), 32);
      record.writeBigUInt64LE(BigInt(directory.length), 40);
      record.writeBigUInt64LE(BigInt(start), 48);
      const locator = Buffer.alloc(20);
      locator.writeUInt32LE(ZIP64_LOCATOR, 0);
      locator.writeBigUInt64LE(BigInt(start + directory.length), 8);
      locator.writeUInt32LE(1, 16);
      out.push(record, locator);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(END_OF_DIRECTORY, 0);
    end.writeUInt16LE(zip64 ? MAX_16 : this.count, 8);
    end.writeUInt16LE(zip64 ? MAX_16 : this.count, 10);
    end.writeUInt32LE(zip64 ? MAX_32 : directory.length, 12);
    end.writeUInt32LE(zip64 ? MAX_32 : start, 16);
    out.push(end);
    return out;
  }
}

/**
 * A ZIP archive of the entries, built in memory. No new dependency: Node's zlib gives deflate and
 * CRC-32.
 */
export function zipArchive(entries: readonly ZipEntry[], options: ZipOptions = {}): Buffer {
  const writer = new ZipWriter(options);
  const parts = entries.flatMap((e) => writer.add(e));
  return Buffer.concat([...parts, ...writer.finish()]);
}

/**
 * The same archive as a stream (M12 plan section 4.6): each entry is read from `entries` only
 * when the stream needs it, so one entry's bytes are in memory at a time. An error from `entries`
 * destroys the stream, so whatever consumes it (a multipart upload) aborts.
 */
export function zipStream(entries: AsyncIterable<ZipEntry>, options: ZipOptions = {}): Readable {
  const writer = new ZipWriter(options);
  async function* chunks() {
    for await (const entry of entries) yield* await writer.addAsync(entry);
    yield* writer.finish();
  }
  return Readable.from(chunks(), { objectMode: false });
}
