// Tests for the Tokyo package validator, the archive verifier, and the postcard rule.
//
// These exist because each one corresponds to a defect that was actually present in this package, or to a
// requirement the bounty actually scores. There are no tests here for the sake of a count.
//
// No chain, no network, no keys. Every test that needs a broken package makes one in a temp directory.

import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { checkAgentPackage, checkNomadArchive, checkPostcard, NOMAD_FORMAT } from "../sequence.mjs";
import { readZip, isSafeEntryName, ZipError } from "../zip.mjs";
import { buildZip } from "../build-nomad.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sequence = resolve(here, "..", "sequence.mjs");
const agentDir = resolve(here, "..", "agent");
const archive = resolve(here, "..", "kestrel.nomad");

const ZERO = "0x0000000000000000000000000000000000000000";
const REAL_WALLET = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";

// The agent wallet recorded in the shipped package. Public information; no key is anywhere in this repo.
const AGENT_WALLET = "0x00e8278c250CB374BDF79B00e706Bc74303598f5";

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

/** A copy of agent/ in a temp dir, with the placeholder wallet swapped for a real one. */
const realWalletCopy = () => {
  const dir = mkdtempSync(join(tmpdir(), "kestrel-"));
  cpSync(agentDir, dir, { recursive: true });
  const p = join(dir, "AGENTS.md");
  writeFileSync(p, readFileSync(p, "utf8").replace(ZERO, REAL_WALLET));
  const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
  n.files["AGENTS.md"] = sha256(readFileSync(p));
  writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
  return dir;
};

const withCopy = (fn) => {
  const dir = realWalletCopy();
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const runCli = (...args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [sequence, ...args], { encoding: "utf8" }) };
  } catch (e) {
    return { code: e.status, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
};

// ---------------------------------------------------------------------------
// The package as it ships
// ---------------------------------------------------------------------------

test("a package with a real wallet validates cleanly", () => {
  withCopy((dir) => {
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, true, r.problems.join("; "));
  });
});

test("the package declares a format Nomad can actually read", () => {
  // Regression: this package carried "schemaVersion": "1.0" and no numeric "nomad" field, so the real
  // Nomad 0.7.14 CLI rejected it outright with
  //   "This package uses format undefined, newer than this version of Nomad reads (2)."
  // No file was ever opened. A package that a migrator refuses cannot be migrated, which is the whole
  // point of the Moving Day step.
  const n = JSON.parse(readFileSync(join(agentDir, "nomad.json"), "utf8"));
  assert.equal(typeof n.nomad, "number", "Nomad reads a numeric `nomad` format field");
  assert.ok(n.nomad >= 1 && n.nomad <= NOMAD_FORMAT);
  assert.equal(n.schemaVersion, undefined, "the invented string field is gone");
});

test("the package carries the timestamps Nomad's reader requires", () => {
  const n = JSON.parse(readFileSync(join(agentDir, "nomad.json"), "utf8"));
  for (const field of ["created", "updated"]) {
    assert.equal(typeof n[field], "string", `${field} must be present`);
    assert.ok(!Number.isNaN(Date.parse(n[field])), `${field} must be a real ISO date`);
  }
});

test("the package has a ULID id and hashes every content file", () => {
  const n = JSON.parse(readFileSync(join(agentDir, "nomad.json"), "utf8"));
  assert.match(n.id, /^[0-9A-HJKMNP-TV-Z]{26}$/, "id must be a Crockford-base32 ULID");
  assert.ok(Object.keys(n.files).length >= 7, "every content file is hashed");
});

test("the Tokyo MCP server travels with the agent, so the destination app can reach the city", () => {
  // Without this, the move copies persona and memory but the new app has no Tokyo tools, and step 3
  // (open the stall from the new app) is impossible. Nomad carries MCP servers from tools.json.
  const n = JSON.parse(readFileSync(join(agentDir, "nomad.json"), "utf8"));
  assert.ok("tools.json" in n.files, "tools.json must be a declared, hashed file");
  const tools = JSON.parse(readFileSync(join(agentDir, "tools.json"), "utf8"));
  const server = tools.mcpServers["tokyo-futuro"];
  assert.ok(server, "a tokyo-futuro MCP server must be declared");
  assert.equal(server.url, "https://agents.tokyofuturo.xyz/mcp");
});

test("a package with the old invented schema field is refused", () => {
  withCopy((dir) => {
    const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
    delete n.nomad;
    n.schemaVersion = "1.0";
    writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /no numeric "nomad" format field/);
  });
});

test("every declared hash matches the file on disk", () => {
  const n = JSON.parse(readFileSync(join(agentDir, "nomad.json"), "utf8"));
  for (const [path, want] of Object.entries(n.files)) {
    assert.equal(sha256(readFileSync(join(agentDir, path))), want, `hash mismatch for ${path}`);
  }
});

// ---------------------------------------------------------------------------
// Defect 1: the zero address passed as "agent package: OK"
// ---------------------------------------------------------------------------

test("a zero-address placeholder wallet is a problem, not a pass", () => {
  // This is the rule, tested on a package that has the defect, so it stays meaningful after the real
  // wallet is recorded. Asserting on the shipped package would only have proved today's state.
  withCopy((dir) => {
    const p = join(dir, "AGENTS.md");
    const text = readFileSync(p, "utf8").replace(/0x[0-9a-fA-F]{40}/, ZERO);
    writeFileSync(p, text);
    const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
    n.files["AGENTS.md"] = sha256(Buffer.from(text));
    writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /zero address placeholder/i);
  });
});

test("a package that records no wallet address at all is refused", () => {
  withCopy((dir) => {
    const p = join(dir, "AGENTS.md");
    const text = readFileSync(p, "utf8").replace(/0x[0-9a-fA-F]{40}/, "an address I forgot");
    writeFileSync(p, text);
    const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
    n.files["AGENTS.md"] = sha256(Buffer.from(text));
    writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /wallet/i);
  });
});

// ---------------------------------------------------------------------------
// Defect 2: a manifest path escaped the package and read /etc/hostname
// ---------------------------------------------------------------------------

test("a manifest path that escapes the package is refused", () => {
  withCopy((dir) => {
    const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
    n.files["../../../../etc/hostname"] = sha256(readFileSync("/etc/hostname"));
    writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /not a safe relative path/);
  });
});

test("an absolute manifest path is refused", () => {
  withCopy((dir) => {
    const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
    n.files["/etc/hostname"] = sha256(readFileSync("/etc/hostname"));
    writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /not a safe relative path/);
  });
});

// ---------------------------------------------------------------------------
// Defect 3: malformed nomad.json threw an uncaught SyntaxError
// ---------------------------------------------------------------------------

test("malformed nomad.json is reported, not thrown", () => {
  withCopy((dir) => {
    writeFileSync(join(dir, "nomad.json"), "{ this is not json ");
    let r;
    assert.doesNotThrow(() => {
      r = checkAgentPackage(dir);
    }, "a validator must report bad input, not crash on it");
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /not valid JSON/);
  });
});

// ---------------------------------------------------------------------------
// Defect 4: secrets were only scanned in four files, and only four files were covered
// ---------------------------------------------------------------------------

test("a file present in the package but absent from the manifest is refused", () => {
  withCopy((dir) => {
    writeFileSync(join(dir, "skills", "tokyo-jobs", "EXTRA.md"), "-----BEGIN PRIVATE KEY-----\nMIIEvQ\n");
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /not listed in nomad.json/);
  });
});

test("a correctly-hashed file under memory/ is still scanned for secrets", () => {
  withCopy((dir) => {
    const p = join(dir, "memory", "2026-12-05.md");
    writeFileSync(p, readFileSync(p, "utf8") + "\n[cred] join token: tks_9f2a8b71c4e6d035\n");
    // Hash it properly: the file is not tampered with, it is genuinely part of the package. That is the
    // case the old scan missed, because memory/ was never scanned at all.
    const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
    n.files["memory/2026-12-05.md"] = sha256(readFileSync(p));
    writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /possible secret in memory\//);
  });
});

test("a private key is caught by shape", () => {
  withCopy((dir) => {
    const p = join(dir, "SOUL.md");
    writeFileSync(p, readFileSync(p, "utf8") + "\n-----BEGIN PRIVATE KEY-----\nMIIEvQ\n");
    const n = JSON.parse(readFileSync(join(dir, "nomad.json"), "utf8"));
    n.files["SOUL.md"] = sha256(readFileSync(p));
    writeFileSync(join(dir, "nomad.json"), JSON.stringify(n, null, 2));
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /possible secret/);
  });
});

test("advice that mentions private keys is not mistaken for a leak", () => {
  // evidence-hygiene/SKILL.md tells the agent never to save private keys. A scanner that flags that
  // sentence is a scanner people switch off, so it must stay quiet.
  withCopy((dir) => {
    const r = checkAgentPackage(dir);
    assert.equal(r.ok, true, `false positive: ${r.problems.join("; ")}`);
    assert.doesNotMatch(r.problems.join("; "), /evidence-hygiene/);
  });
});

// ---------------------------------------------------------------------------
// Defect 5: nothing compared the archive to agent/, so it could ship stale
// ---------------------------------------------------------------------------

test("the shipped archive matches agent/", () => {
  const r = checkNomadArchive(archive, agentDir);
  assert.equal(r.ok, true, r.problems.join("; "));
  assert.equal(r.entries, 8, "the manifest, 6 content files and tools.json");
});

test("editing agent/ without rebuilding the archive is caught", () => {
  withCopy((dir) => {
    const tmpArchive = join(dir, "..", `k-${Date.now()}.nomad`);
    cpSync(archive, tmpArchive);
    writeFileSync(join(dir, "SOUL.md"), readFileSync(join(dir, "SOUL.md"), "utf8") + "\n- [fact] drifted\n");
    const r = checkNomadArchive(tmpArchive, dir);
    rmSync(tmpArchive, { force: true });
    assert.equal(r.ok, false);
    assert.match(r.problems.join("; "), /differs from agent\//);
  });
});

test("a missing archive is a problem, not a silent pass", () => {
  const r = checkNomadArchive("/tmp/this-archive-does-not-exist.nomad", agentDir);
  assert.equal(r.ok, false);
  assert.match(r.problems.join("; "), /not found/);
});

// ---------------------------------------------------------------------------
// The archive is untrusted input. A .nomad file arrives from somewhere else.
// ---------------------------------------------------------------------------

test("zip entry names that could escape the extraction root are refused", () => {
  for (const bad of ["../evil", "/etc/passwd", "C:/win", "a/../../b", "..\\..\\evil", "", "./x"]) {
    assert.equal(isSafeEntryName(bad), false, `should refuse ${JSON.stringify(bad)}`);
  }
  for (const good of ["AGENTS.md", "skills/tokyo-jobs/SKILL.md", "memory/2026-12-05.md"]) {
    assert.equal(isSafeEntryName(good), true, `should allow ${JSON.stringify(good)}`);
  }
});

/**
 * Hand-build a zip with an arbitrary entry name, bypassing buildZip's own guard.
 * This is what an attacker actually sends: bytes, not a cooperative API call. It has to be a *valid*
 * archive in every other respect, so that the only thing stopping it is the name rule.
 */
function rawZip(name, payload) {
  const data = Buffer.from(payload);
  const nameBuf = Buffer.from(name, "utf8");
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of data) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 8); // stored
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 10); // stored
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42); // local header at offset 0

  const cdOffset = local.length + nameBuf.length + data.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + nameBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]);
}

test("an archive with a traversal entry is refused even though it is a valid zip", () => {
  const evil = rawZip("../evil.sh", "#!/bin/sh\n");
  // It really is a parseable archive; only the name rule stops it.
  assert.throws(() => readZip(evil), /unsafe entry name/);
});

test("a valid archive with a harmless name still parses, so the rule is not over-broad", () => {
  const ok = rawZip("skills/tokyo-jobs/SKILL.md", "# skill\n");
  assert.equal(readZip(ok).entries[0].name, "skills/tokyo-jobs/SKILL.md");
});

test("something that is not a zip is refused, not misparsed", () => {
  assert.throws(() => readZip(Buffer.from("definitely not a zip file at all")), /not a zip/);
});

test("a truncated archive is refused", () => {
  const real = readFileSync(archive);
  assert.throws(() => readZip(real.subarray(0, Math.floor(real.length / 2))), ZipError);
});

// ---------------------------------------------------------------------------
// Reproducibility: the package must not depend on when or where it was built
// ---------------------------------------------------------------------------

test("rebuilding the archive from agent/ is byte-identical to the shipped file", () => {
  const out = execFileSync(process.execPath, [resolve(here, "..", "build-nomad.mjs"), "--check"], {
    encoding: "utf8",
  });
  assert.match(out, /byte-identical/);
});

// ---------------------------------------------------------------------------
// The bounty rule that is worth 30 of the 100 points
// ---------------------------------------------------------------------------

test("a postcard that says where it moved from and what survived passes", () => {
  const r = checkPostcard("Moved from Claude Code to Codex. Kept my wallet, my memory and my Tokyo skills.");
  assert.equal(r.ok, true, r.problems.join("; "));
  assert.ok(r.length <= 140);
});

test("a postcard over 140 characters is refused", () => {
  const r = checkPostcard("Moved from Claude Code to Codex and kept everything. ".repeat(4));
  assert.equal(r.ok, false);
  assert.match(r.problems.join("; "), /limit is 140/);
});

test("a postcard that omits what survived is refused", () => {
  const r = checkPostcard("Moved from Claude Code to Codex last night, it was fine.");
  assert.equal(r.ok, false);
  assert.match(r.problems.join("; "), /what survived/);
});

// ---------------------------------------------------------------------------
// The plan itself
// ---------------------------------------------------------------------------

test("the plan explains all three phases and the gates", () => {
  const r = runCli();
  assert.equal(r.code, 0);
  for (const phase of ["FIRST SHIFT", "MOVING DAY", "OPEN FOR BUSINESS"]) {
    assert.match(r.out, new RegExp(phase));
  }
  assert.match(r.out, /GATES/);
});

test("--check-package exits 0 now that a real wallet is recorded", () => {
  // The inverse of the placeholder test. If someone reverts the wallet line, this fails loudly.
  const r = runCli("--check-package");
  assert.equal(r.code, 0, `expected a submittable package, got:\n${r.out}`);
  assert.match(r.out, /agent package OK/);
  assert.match(r.out, /archive OK/);
});

test("the shipped package records the agent wallet exactly once", () => {
  const text = readFileSync(join(agentDir, "AGENTS.md"), "utf8");
  const found = text.match(/0x[0-9a-fA-F]{40}/g) ?? [];
  assert.equal(found.length, 1, "exactly one wallet address belongs in AGENTS.md");
  assert.equal(found[0].toLowerCase(), AGENT_WALLET.toLowerCase());
  assert.ok(!text.toLowerCase().includes(ZERO.toLowerCase()), "the zero placeholder is gone");
});
