// Minimal, dependency-free ZIP reader for verifying a .nomad package.
//
// We do not shell out to `unzip` and we do not pull in a library: the package is small, the format is
// well documented, and a verifier that needs no install is a verifier anyone can run. Only what a
// Nomad package uses is implemented: stored (0) and deflate (8), no encryption, no multi-disk.
//
// Every entry is validated before its bytes are inflated:
//   * name is a safe relative path (no absolute path, no drive letter, no "..", no backslash escapes)
//   * uncompressed size is reported from the central directory and the inflated length must match it
//   * compression ratio is capped, so a zip bomb cannot exhaust memory
// A .nomad file is plain input from somewhere else. Treat it as hostile.

import { inflateRawSync } from "node:zlib";

export class ZipError extends Error {}

const MAX_UNCOMPRESSED = 8 * 1024 * 1024; // a Nomad package of markdown is kilobytes, not megabytes
const MAX_ENTRIES = 512;
const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

/** Reject any name that could escape the extraction root or collide with an absolute path. */
export function isSafeEntryName(name) {
  if (typeof name !== "string" || name.length === 0) return false;
  if (name.length > 512) return false;
  if (name.includes("\0")) return false;
  if (name.includes("\\")) return false; // never a valid separator; some zips smuggle traversal this way
  if (name.startsWith("/")) return false;
  if (/^[a-zA-Z]:/.test(name)) return false; // C: / c:
  const parts = name.replace(/\/$/, "").split("/");
  if (parts.some((p) => p === ".." || p === "." || p === "")) return false;
  return true;
}

function findEndOfCentralDirectory(buf) {
  // The EOCD is at the very end, after an optional comment of up to 65535 bytes.
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  throw new ZipError("not a zip: no end-of-central-directory record");
}

/**
 * Read a .nomad / .zip from a Buffer.
 * Returns { entries: [{ name, size, compressedSize, method, data }], comment } with data inflated.
 */
export function readZip(buf) {
  if (!Buffer.isBuffer(buf)) throw new ZipError("readZip expects a Buffer");
  if (buf.length < 22) throw new ZipError("too small to be a zip");
  const eocd = findEndOfCentralDirectory(buf);

  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (total > MAX_ENTRIES) throw new ZipError(`too many entries (${total})`);
  if (cdOffset + cdSize > buf.length) throw new ZipError("central directory runs past end of file");

  const entries = [];
  const seen = new Set();
  let p = cdOffset;

  for (let i = 0; i < total; i++) {
    if (p + 46 > buf.length) throw new ZipError("truncated central directory");
    if (buf.readUInt32LE(p) !== SIG_CENTRAL) throw new ZipError(`bad central directory signature at entry ${i}`);

    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);

    if (!isSafeEntryName(name)) throw new ZipError(`unsafe entry name: ${JSON.stringify(name)}`);
    if (seen.has(name)) throw new ZipError(`duplicate entry name: ${name}`);
    seen.add(name);

    if (size > MAX_UNCOMPRESSED) throw new ZipError(`${name}: declared size ${size} exceeds limit`);
    if (compressedSize > 0 && size / compressedSize > 200) throw new ZipError(`${name}: implausible compression ratio`);

    if (localOffset + 30 > buf.length) throw new ZipError(`${name}: local header offset out of range`);
    if (buf.readUInt32LE(localOffset) !== SIG_LOCAL) throw new ZipError(`${name}: bad local header signature`);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) throw new ZipError(`${name}: data runs past end of file`);

    const raw = buf.subarray(dataStart, dataEnd);
    let data;
    if (method === 0) {
      data = Buffer.from(raw);
    } else if (method === 8) {
      try {
        data = inflateRawSync(raw, { maxOutputLength: MAX_UNCOMPRESSED });
      } catch (e) {
        throw new ZipError(`${name}: cannot inflate (${e.message})`);
      }
    } else {
      throw new ZipError(`${name}: unsupported compression method ${method}`);
    }
    if (data.length !== size) throw new ZipError(`${name}: inflated ${data.length} bytes, header says ${size}`);

    entries.push({ name, size, compressedSize, method, data });
    p += 46 + nameLen + extraLen + commentLen;
  }

  return { entries, comment: "" };
}

/** Convenience: read a zip and give back a Map of name -> Buffer. */
export function readZipToMap(buf) {
  const { entries } = readZip(buf);
  return new Map(entries.map((e) => [e.name, e.data]));
}
