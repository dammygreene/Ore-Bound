// Tests for the Tokyo package validator. No chain, no network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sequence = resolve(here, "..", "sequence.mjs");
const agentDir = resolve(here, "..", "agent");

const run = (...args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [sequence, ...args], { encoding: "utf8" }) };
  } catch (e) {
    return { code: e.status, out: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
};

const copyAgent = () => {
  const dir = mkdtempSync(join(tmpdir(), "kestrel-"));
  cpSync(agentDir, dir, { recursive: true });
  return dir;
};

test("the shipped package validates", () => {
  const r = run("--check-agent");
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /agent package OK/);
});

test("the package is Nomad Universal Agent Format: schema 1.0 and a ULID id", () => {
  const n = JSON.parse(readFileSync(join(agentDir, "nomad.json"), "utf8"));
  assert.equal(n.schemaVersion, "1.0");
  assert.match(n.id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.ok(Object.keys(n.files).length >= 6, "every content file is hashed");
});

test("every declared hash matches the file on disk", () => {
  const n = JSON.parse(readFileSync(join(agentDir, "nomad.json"), "utf8"));
  for (const [path, want] of Object.entries(n.files)) {
    const got = createHash("sha256").update(readFileSync(join(agentDir, path))).digest("hex");
    assert.equal(got, want, `hash mismatch for ${path}`);
  }
});

test("a tampered file is caught", () => {
  const dir = copyAgent();
  writeFileSync(join(dir, "MEMORY.md"), "- [fact] tampered\n");
  const r = execFileSync(process.execPath, ["-e", `
    import { checkAgentPackage } from "${sequence}";
    const r = checkAgentPackage(${JSON.stringify(dir)});
    console.log(r.ok ? "OK" : "PROBLEMS " + r.problems.join("; "));
  `], { encoding: "utf8", cwd: dirname(sequence) });
  rmSync(dir, { recursive: true, force: true });
  assert.match(r, /hash mismatch|possible secret/i);
});

test("a package that records no wallet address is refused", () => {
  const dir = copyAgent();
  const p = join(dir, "AGENTS.md");
  writeFileSync(p, readFileSync(p, "utf8").replace(/0x[0-9a-fA-F]{40}/, "an address I forgot"));
  const r = execFileSync(process.execPath, ["-e", `
    import { checkAgentPackage } from "${sequence}";
    const r = checkAgentPackage(${JSON.stringify(dir)});
    console.log(r.ok ? "OK" : "PROBLEMS " + r.problems.join("; "));
  `], { encoding: "utf8", cwd: dirname(sequence) });
  rmSync(dir, { recursive: true, force: true });
  assert.match(r, /wallet/i);
});

test("a package carrying something key-shaped is refused", () => {
  const dir = copyAgent();
  const p = join(dir, "MEMORY.md");
  writeFileSync(p, readFileSync(p, "utf8") + "\n-----BEGIN PRIVATE KEY-----\n");
  const r = execFileSync(process.execPath, ["-e", `
    import { checkAgentPackage } from "${sequence}";
    const r = checkAgentPackage(${JSON.stringify(dir)});
    console.log(r.ok ? "OK" : "PROBLEMS " + r.problems.join("; "));
  `], { encoding: "utf8", cwd: dirname(sequence) });
  rmSync(dir, { recursive: true, force: true });
  assert.match(r, /possible secret/i);
});

test("the plan explains all three phases and the gates", () => {
  const r = run();
  assert.equal(r.code, 0);
  for (const phase of ["FIRST SHIFT", "MOVING DAY", "OPEN FOR BUSINESS"]) assert.match(r.out, new RegExp(phase));
  assert.match(r.out, /GATES/);
});
