#!/usr/bin/env node
// Build kestrel.nomad reproducibly, and refresh nomad.json's hashes from the real files.
//
//   node build-nomad.mjs --check    does the archive match agent/ ? exit 1 if not
//   node build-nomad.mjs            rebuild nomad.json hashes, then rebuild kestrel.nomad
//
// The package is what actually travels to the next app, so the important property is that anyone can
// rebuild it and get the same bytes. Everything that normally varies between runs is pinned:
//   * entries are stored in sorted order
//   * the DOS timestamp is the fixed 1980-01-01 zero value, not "now"
//   * deflate level is fixed, and Node's zlib is deterministic for a given level
//   * no extra fields, no comment, no directory entries
// Given the same agent/ directory, the output is byte-identical on any machine. --check proves it by
// rebuilding in memory and comparing against the file on disk.
//
// This does not touch the network and does not sign anything.

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { resolve, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readZip, isSafeEntryName } from "./zip.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const agentDir = resolve(here, "agent");
const archivePath = resolve(here, "kestrel.nomad");
const manifestPath = join(agentDir, "nomad.json");

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

// Fixed DOS timestamp: 1980-01-01 00:00:00. Real files have real mtimes, but the package must not depend
// on when it was built.
const DOS_DATE = 0x0021;
const DOS_TIME = 0x0000;
const DEFLATE_LEVEL = 9;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Sorted relative POSIX paths of every file that goes INTO the archive, manifest included (7 entries). */
export function listPackageFiles(dir = agentDir) {
  return walk(dir);
}

/** All files under dir as sorted relative POSIX paths. */
function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const full = join(dir, name.name);
    if (name.isDirectory()) walk(full, base, out);
    else if (name.isFile()) out.push(full.slice(base.length + 1).split(sep).join("/"));
  }
  return out.sort();
}

/** Build a zip Buffer from [{name, data}], deterministically. */
export function buildZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const { name, data } of files) {
    if (!isSafeEntryName(name)) throw new Error(`refusing to package an unsafe name: ${JSON.stringify(name)}`);
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const compressed = deflateRawSync(data, { level: DEFLATE_LEVEL });

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // no extra field

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central directory header
    central.writeUInt16LE(20, 4); // made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 names
    central.writeUInt16LE(8, 10); // deflate
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs: regular file 0644
    central.writeUInt32LE(offset, 42);

    locals.push(local, nameBuf, compressed);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }

  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // disk
  eocd.writeUInt16LE(0, 6); // cd start disk
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // no comment

  return Buffer.concat([...locals, cd, eocd]);
}

/** Refresh the `files` hashes in agent/nomad.json from the actual bytes on disk. */
export function refreshManifest(dir = agentDir) {
  const p = join(dir, "nomad.json");
  const manifest = JSON.parse(readFileSync(p, "utf8"));
  const files = walk(dir).filter((f) => f !== "nomad.json");
  const next = {};
  for (const rel of files) next[rel] = sha256(readFileSync(join(dir, rel)));
  manifest.files = next;
  writeFileSync(p, JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

/** Build the archive bytes from agent/ without writing anything. */
function buildFrom(dir = agentDir) {
  const files = walk(dir).map((rel) => ({ name: rel, data: readFileSync(join(dir, rel)) }));
  return buildZip(files);
}

const invokedDirectly =
  process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1]).replace(/\\/g, "/")}`).href;
const args = invokedDirectly ? process.argv.slice(2) : [];

if (args.includes("--check")) {
  if (!existsSync(archivePath)) {
    console.log("archive missing");
    process.exit(1);
  }
  const want = buildFrom();
  const have = readFileSync(archivePath);
  if (Buffer.compare(want, have) === 0) {
    console.log(`reproducible: rebuild is byte-identical (${have.length} bytes, sha256 ${sha256(have)})`);
  } else {
    // Say what actually differs; "not reproducible" alone is not actionable.
    console.log(`NOT reproducible: on disk ${have.length} bytes / ${sha256(have)}`);
    console.log(`               rebuild ${want.length} bytes / ${sha256(want)}`);
    const a = readZip(have).entries.map((e) => e.name).sort();
    const b = readZip(want).entries.map((e) => e.name).sort();
    const onlyA = a.filter((x) => !b.includes(x));
    const onlyB = b.filter((x) => !a.includes(x));
    if (onlyA.length || onlyB.length) {
      if (onlyA.length) console.log(`  only in archive: ${onlyA.join(", ")}`);
      if (onlyB.length) console.log(`  only in agent/: ${onlyB.join(", ")}`);
    } else {
      console.log("  same entry names; content or container bytes differ");
    }
    process.exit(1);
  }
} else if (invokedDirectly) {
  const manifest = refreshManifest();
  const buf = buildFrom();
  writeFileSync(archivePath, buf);
  console.log(`refreshed hashes for ${Object.keys(manifest.files).length} files`);
  console.log(`wrote ${archivePath} (${buf.length} bytes, sha256 ${sha256(buf)})`);
  console.log("now run: node sequence.mjs --check-package");
}
