/**
 * A minimal ZIP writer, for downloading a set of sheets or a design as one file, and a reader
 * for the files it writes. Entries are deflated where the browser can (CompressionStream) and
 * stored otherwise.
 */

/** A file in the archive: text, written as UTF-8, or bytes. */
export type ZipEntry = { name: string; text: string } | { name: string; data: Uint8Array };

let table: Uint32Array | null = null;

function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/** The entries as a ZIP archive, dated now. */
export async function zip(entries: ZipEntry[], now = new Date()): Promise<Blob> {
  const utf8 = new TextEncoder();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // Compress every entry at once, then lay them out in order.
  const raws = entries.map((e) => ('text' in e ? utf8.encode(e.text) : e.data));
  const packs = await Promise.all(raws.map(deflate));
  for (const [i, e] of entries.entries()) {
    const name = utf8.encode(e.name);
    const raw = raws[i], packed = packs[i];
    const method = packed && packed.length < raw.length ? 8 : 0;
    const body = method ? packed! : raw;
    const crc = crc32(raw);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // names are UTF-8
    local.setUint16(8, method, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name as BlobPart, body as BlobPart);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(10, method, true);
    dir.setUint16(12, time, true);
    dir.setUint16(14, date, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, body.length, true);
    dir.setUint32(24, raw.length, true);
    dir.setUint16(28, name.length, true);
    dir.setUint32(42, offset, true);
    const record = new Uint8Array(46 + name.length);
    record.set(new Uint8Array(dir.buffer), 0);
    record.set(name, 46);
    central.push(record);
    offset += 30 + name.length + body.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer], { type: 'application/zip' });
}

/** Inflate an entry, stopping as soon as it grows past the size its record gives. */
async function inflate(data: Uint8Array, size: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new ZipError('This browser can’t unpack compressed files.');
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(size);
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > size) throw new ZipError('The file is damaged.');
      out.set(value, n);
      n += value.length;
    }
  } catch (e) {
    void reader.cancel().catch(() => {});
    throw e instanceof ZipError ? e : new ZipError('The file is damaged.');
  }
  if (n !== size) throw new ZipError('The file is damaged.');
  return out;
}

/** A ZIP archive that can't be read, with a message that says why in plain words. */
export class ZipError extends Error {}

/**
 * The entries of a ZIP archive by name, as bytes: stored or deflated entries, no encryption, no
 * ZIP64. Entries larger than `most` bytes unpacked, or all of them together, are refused.
 */
export async function unzip(file: Blob, most = 64 << 20): Promise<Map<string, Uint8Array>> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // The end record sits in the last 22 bytes, or before a comment of up to 64 KiB.
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('That isn’t a ZIP file.');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const utf8 = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || v.getUint32(at, true) !== 0x02014b50) throw new ZipError('The file is damaged.');
    const flags = v.getUint16(at + 8, true);
    const method = v.getUint16(at + 10, true);
    const crc = v.getUint32(at + 16, true);
    const packed = v.getUint32(at + 20, true);
    const size = v.getUint32(at + 24, true);
    const nameLength = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = utf8.decode(buf.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    if (flags & 1) throw new ZipError('Encrypted files can’t be read.');
    if (method !== 0 && method !== 8) throw new ZipError('The file is packed in a way this app can’t read.');
    total += size;
    if (size > most || total > most) throw new ZipError('The file is too large.');
    if (local + 30 > buf.length || v.getUint32(local, true) !== 0x04034b50) throw new ZipError('The file is damaged.');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    if (start + packed > buf.length) throw new ZipError('The file is damaged.');
    const body = buf.subarray(start, start + packed);
    const data = method === 8 ? await inflate(body, size) : body.slice();
    if (data.length !== size || crc32(data) !== crc) throw new ZipError('The file is damaged.');
    out.set(name, data);
  }
  return out;
}
