#!/usr/bin/env node
// Record the agent's public wallet address in AGENTS.md, then rebuild the package.
//
//   node set-wallet.mjs 0xADDRESS
//
// This only accepts a PUBLIC address. It rejects anything that looks like a private key or a seed phrase,
// because this file is committed and a pasted secret would be unrecoverable. The address is checked with
// EIP-55 so a typo is caught before it lands in a submission.
//
// What it deliberately does NOT do: create a wallet, hold a key, or sign. Create the agent wallet in your
// own wallet software, in a browser where the key stays, then pass its address here.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { refreshManifest, buildZip, listPackageFiles } from "./build-nomad.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const agentDir = resolve(here, "agent");
const ZERO = "0x0000000000000000000000000000000000000000";

// keccak256 is not in node:crypto. For address checksumming we only need 32 bytes of keccak, and pulling
// in a dependency for that is not worth it, so use the same table-driven implementation other tools use.
// (Reference implementation of Keccak-256, not SHA3-256: the padding differs by one byte.)
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn,
  0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n,
  0x0000000080008009n, 0x000000008000000an, 0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROT = [
  [0, 36, 3, 41, 18], [1, 44, 10, 45, 2], [62, 6, 43, 15, 61], [28, 55, 25, 21, 56], [27, 20, 39, 8, 14],
];
const MASK = (1n << 64n) - 1n;
const rotl = (x, n) => ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK;

function keccakF(s) {
  for (let round = 0; round < 24; round++) {
    const C = [0, 1, 2, 3, 4].map((x) => s[x][0] ^ s[x][1] ^ s[x][2] ^ s[x][3] ^ s[x][4]);
    for (let x = 0; x < 5; x++) {
      const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
      for (let y = 0; y < 5; y++) s[x][y] ^= D;
    }
    const B = [[0n, 0n, 0n, 0n, 0n], [0n, 0n, 0n, 0n, 0n], [0n, 0n, 0n, 0n, 0n], [0n, 0n, 0n, 0n, 0n], [0n, 0n, 0n, 0n, 0n]];
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++) B[y][(2 * x + 3 * y) % 5] = rotl(s[x][y], ROT[x][y]);
    for (let x = 0; x < 5; x++)
      for (let y = 0; y < 5; y++) s[x][y] = B[x][y] ^ (~B[(x + 1) % 5][y] & MASK & B[(x + 2) % 5][y]);
    s[0][0] ^= RC[round];
  }
}

function keccak256(bytes) {
  const rate = 136;
  const s = Array.from({ length: 5 }, () => [0n, 0n, 0n, 0n, 0n]);
  const pad = Buffer.alloc(rate);
  const padded = Buffer.concat([bytes, Buffer.from([0x01])]);
  const total = Math.ceil((bytes.length + 1) / rate) * rate;
  const buf = Buffer.alloc(total);
  padded.copy(buf);
  buf[bytes.length] = 0x01;
  buf[total - 1] ^= 0x80;

  for (let off = 0; off < total; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      const lane = buf.readBigUInt64LE(off + i * 8);
      s[i % 5][Math.floor(i / 5)] ^= lane;
    }
    keccakF(s);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i % 5][Math.floor(i / 5)] & MASK, i * 8);
  return out;
}

/** EIP-55 mixed-case checksum. */
function toChecksumAddress(addr) {
  const lower = addr.toLowerCase().replace(/^0x/, "");
  const hash = keccak256(Buffer.from(lower, "ascii")).toString("hex");
  let out = "0x";
  for (let i = 0; i < lower.length; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

const arg = process.argv[2];

if (!arg) {
  console.log("usage: node set-wallet.mjs 0x<40 hex chars>");
  console.log("the address is PUBLIC only. never paste a private key or seed phrase here.");
  process.exit(1);
}

// Refuse anything secret-shaped outright, before any parsing.
if (/-----BEGIN|private key|seed ?phrase|mnemonic/i.test(arg) || /^[0-9a-fA-F]{64}$/.test(arg)) {
  console.error("REFUSED: that looks like a private key or seed material, not a public address.");
  console.error("Nothing was written. Do not paste keys into a terminal that writes to a repo.");
  process.exit(2);
}

const bare = arg.trim().replace(/^0x/i, "");
if (!/^[0-9a-fA-F]{40}$/.test(bare)) {
  console.error(`REFUSED: "${arg}" is not a 20-byte hex address.`);
  process.exit(2);
}
if (bare.toLowerCase() === ZERO.replace(/^0x/, "")) {
  console.error("REFUSED: that is the zero address, which no one can sign for.");
  process.exit(2);
}

const checksummed = toChecksumAddress(bare);
// If the caller supplied mixed case, it is meant as a checksum: it must match, or it is a typo.
if (bare !== bare.toLowerCase() && arg.replace(/^0x/i, "") !== checksummed.slice(2)) {
  console.error("REFUSED: mixed-case address fails its EIP-55 checksum, so it is probably mistyped.");
  console.error(`  given:    ${arg}`);
  console.error(`  expected: ${checksummed}`);
  process.exit(2);
}

const agentsPath = join(agentDir, "AGENTS.md");
let text = readFileSync(agentsPath, "utf8");
if (!text.includes(ZERO)) {
  const existing = text.match(/0x[0-9a-fA-F]{40}/)?.[0];
  console.error(`AGENTS.md already records a wallet (${existing ?? "none found"}).`);
  console.error("Remove that line by hand if you really mean to replace it, then re-run.");
  process.exit(1);
}

// Replace the zero placeholder, then remove the whole italic note that followed it -- including the
// emphasis markers *, otherwise "*_(replace ...)_*" leaves a dangling "**" behind.
text = text.replace(ZERO, checksummed);
text = text.replace(/[ \t]*\*?\*?\s*\(replace[^)]*\)\s*\*?\*?/gi, "");
writeFileSync(agentsPath, text.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n"));

refreshManifest(agentDir);
// Build from the directory listing, never a hand-typed list: a forgotten entry is how the archive and
// agent/ drift apart in the first place.
const files = listPackageFiles(agentDir).map((name) => ({ name, data: readFileSync(join(agentDir, name)) }));
writeFileSync(resolve(here, "kestrel.nomad"), buildZip(files));

console.log(`recorded ${checksummed} in AGENTS.md`);
console.log("rebuilt nomad.json hashes and kestrel.nomad");
console.log("next: node sequence.mjs --check-package   (expect exit 0)");
