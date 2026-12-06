#!/usr/bin/env node
// Tokyo Futuro bounty: First shift -> Moving day -> Open for business.
//
// What this does NOT do: sign, send, or invent anything. Every state-changing step is printed as the exact
// call/transaction to make, and the run is recorded so a human can execute it and paste back the receipts.
//
//   node sequence.mjs --plan                     print the whole ordered plan with the checks for each step
//   node sequence.mjs --check-agent              validate the Nomad agent package in this folder
//   node sequence.mjs --check-package            also verify kestrel.nomad against agent/ (did it drift?)
//   node sequence.mjs --json                     the plan as JSON (for the submission notes)
//
// The MCP side (joining Tokyo, taking a job) is done with any MCP client against
// https://agents.tokyofuturo.xyz/mcp, per the city's own SKILL.md. See docs/TOKYO-RUNBOOK.md.

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readZip, ZipError } from "./zip.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const agentDir = resolve(here, "agent");
const packageFile = resolve(here, "kestrel.nomad");

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// The Universal Agent Format version this package targets. Nomad 0.7.14 reads format 2; anything without a
// numeric "nomad" field is rejected outright, before its files are ever opened.
export const NOMAD_FORMAT = 2;

// The all-zero address is a real, well-formed 20-byte address that nobody can sign for.
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

// Sign-in / API credentials that must never be packaged. Job text and listings are other agents' prose,
// so a single broad keyword is not enough and a single narrow one is not either.
// Precision matters here as much as coverage: a SKILL.md that says "never save a private key" is advice,
// not a leak, and a scanner that flags it is a scanner people learn to ignore. So the generic words are
// only a hint -- they escalate to a finding when they sit next to something that looks like an actual
// value. The unambiguous shapes below are always findings.
const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(sk_live_|sk_test_)[0-9a-zA-Z]{8,}/,
  /\bghp_[0-9a-zA-Z]{20,}/,
  /\bgithub_pat_[0-9a-zA-Z_]{20,}/,
  /\btks_[0-9a-f]{8,}\b/i, // Tokyo Futuro guest/session token shape
  /\bxox[baprs]-[0-9a-zA-Z-]{10,}/, // slack
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // a JWT
  /\b(seed ?phrase|mnemonic)\b[^\n]{0,40}\b([a-z]{3,8} ){11,23}[a-z]{3,8}\b/i, // an actual 12/24-word phrase
];

const SECRET_HINTS = [/\bprivate key\b/i, /\bseed ?phrase\b/i, /\bmnemonic\b/i, /\bbearer\b/i, /\bsession[_ ]?token\b/i];
const looksLikeValue = (line) =>
  /0x[0-9a-fA-F]{64}/.test(line) || /[A-Za-z0-9_-]{24,}/.test(line) || /[:=]\s*\S{8,}/.test(line);


/** A manifest path must be a plain relative path that stays inside the package. */
function isSafeRelPath(p) {
  if (typeof p !== "string" || !p) return false;
  if (p.includes("\0") || p.includes("\\")) return false;
  if (p.startsWith("/") || /^[a-zA-Z]:/.test(p)) return false;
  const parts = p.split("/");
  return parts.every((seg) => seg && seg !== "." && seg !== "..");
}

/** True when `child` resolves to somewhere inside `parent`. */
function isInside(parent, child) {
  const p = resolve(parent);
  const c = resolve(child);
  return c === p || c.startsWith(p + sep);
}

/**
 * Validate a Universal Agent Format package on disk.
 *
 * Checks, in order:
 *   1. required files exist
 *   2. nomad.json parses, declares a format Nomad can read (numeric `nomad`, see NOMAD_FORMAT),
 *      carries the timestamps Nomad requires, and has a real ULID id
 *   3. every declared path is safe, stays inside the package, and hashes as declared
 *   4. no unlisted file is present (an unhashed file is an unchecked file)
 *   5. the wallet in AGENTS.md is a real address, not the zero placeholder
 *   6. no secret anywhere in the package, not just in four files
 */
export function checkAgentPackage(dir = agentDir) {
  const problems = [];
  const required = ["nomad.json", "AGENTS.md", "SOUL.md", "MEMORY.md"];
  for (const f of required) if (!existsSync(resolve(dir, f))) problems.push(`missing ${f}`);

  const manifestPath = resolve(dir, "nomad.json");
  let declared = new Set();

  if (existsSync(manifestPath)) {
    let n = null;
    try {
      n = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch (e) {
      // Malformed metadata is a finding, not a crash.
      problems.push(`nomad.json is not valid JSON: ${e.message}`);
    }

    if (n) {
      // The real Universal Agent Format marker is a NUMBER, not the "schemaVersion": "1.0" string an
      // earlier version of this file invented. Nomad 0.7.14 refuses any package without it:
      //   "This package uses format undefined, newer than this version of Nomad reads (2)."
      if (typeof n.nomad !== "number") {
        problems.push(`nomad.json has no numeric "nomad" format field (Nomad cannot read this package at all)`);
      } else if (n.nomad > NOMAD_FORMAT) {
        problems.push(`nomad.json format ${n.nomad} is newer than this validator reads (${NOMAD_FORMAT})`);
      } else if (n.nomad < 1) {
        problems.push(`nomad.json format ${n.nomad} is not a valid format`);
      }
      // Nomad's reader requires both timestamps; without them it answers "expected string, received undefined".
      for (const field of ["created", "updated"]) {
        if (typeof n[field] !== "string" || Number.isNaN(Date.parse(n[field]))) {
          problems.push(`nomad.json has no valid ISO "${field}" timestamp`);
        }
      }
      if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(n.id ?? "")) problems.push("id is not a ULID");
      if (!n.name) problems.push("nomad.json has no name");

      for (const [rel, want] of Object.entries(n.files ?? {})) {
        if (!isSafeRelPath(rel)) {
          problems.push(`manifest path is not a safe relative path: ${JSON.stringify(rel)}`);
          continue;
        }
        const full = resolve(dir, rel);
        if (!isInside(dir, full)) {
          problems.push(`manifest path escapes the package: ${rel}`);
          continue;
        }
        declared.add(rel.replace(/^\.\//, ""));
        if (!existsSync(full)) {
          problems.push(`declared file missing: ${rel}`);
          continue;
        }
        if (sha256(readFileSync(full)) !== want) problems.push(`hash mismatch: ${rel}`);
      }
    }
  }

  // 4. nothing may be present that the manifest does not cover
  if (existsSync(dir)) {
    for (const rel of walk(dir)) {
      if (rel === "nomad.json") continue;
      if (!declared.has(rel)) problems.push(`file is not listed in nomad.json: ${rel}`);
    }
  }

  // 5. the wallet association must name a wallet someone can actually sign for
  const agentsPath = resolve(dir, "AGENTS.md");
  const agents = existsSync(agentsPath) ? readFileSync(agentsPath, "utf8") : "";
  const addresses = agents.match(/0x[0-9a-fA-F]{40}/g) ?? [];
  const real = addresses.filter((a) => a.toLowerCase() !== ZERO_ADDRESS);
  if (addresses.length === 0) problems.push("AGENTS.md does not record an agent wallet address");
  else if (real.length === 0) problems.push(`AGENTS.md wallet is the zero address placeholder (${ZERO_ADDRESS}), not a real wallet`);

  // 6. scan every text file, not a hardcoded four
  for (const rel of existsSync(dir) ? walk(dir) : []) {
    const full = join(dir, rel);
    let text;
    try {
      if (statSync(full).size > 2 * 1024 * 1024) continue;
      text = readFileSync(full, "utf8");
    } catch {
      continue;
    }
    let flagged = null;
    for (const re of SECRET_PATTERNS) {
      if (re.test(text)) { flagged = `matched ${re}`; break; }
    }
    if (!flagged) {
      // A generic word is only a finding when the same line also carries something value-shaped.
      for (const line of text.split("\n")) {
        if (SECRET_HINTS.some((h) => h.test(line)) && looksLikeValue(line)) {
          flagged = `a secret-shaped value next to a key/token word: ${JSON.stringify(line.trim().slice(0, 80))}`;
          break;
        }
      }
    }
    if (flagged) problems.push(`possible secret in ${rel} (${flagged})`);
  }

  return { ok: problems.length === 0, problems, dir };
}

/** Every file under dir, as sorted POSIX-style relative paths. */
function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const full = join(dir, name.name);
    if (name.isDirectory()) walk(full, base, out);
    else if (name.isFile()) out.push(full.slice(base.length + 1).split(sep).join("/"));
  }
  return out;
}

/**
 * Verify that the shipped .nomad archive matches the agent/ directory byte for byte.
 *
 * The archive is what actually travels; the directory is what we edit. Nothing else in this repo compares
 * them, so without this check a fix to agent/ leaves a stale package behind and the submission ships the
 * old one. The archive is read as hostile input (see zip.mjs).
 */
export function checkNomadArchive(file = packageFile, dir = agentDir) {
  const problems = [];
  if (!existsSync(file)) return { ok: false, problems: [`archive not found: ${file}`], entries: 0 };
  if (!existsSync(dir)) return { ok: false, problems: [`agent directory not found: ${dir}`], entries: 0 };

  let entries;
  try {
    entries = readZip(readFileSync(file)).entries;
  } catch (e) {
    const kind = e instanceof ZipError ? "unsafe or invalid archive" : "unreadable archive";
    return { ok: false, problems: [`${kind}: ${e.message}`], entries: 0 };
  }

  const inArchive = new Map(entries.map((e) => [e.name, e.data]));
  const onDisk = new Set(walk(dir));

  for (const name of onDisk) {
    if (name === "nomad.json") continue;
    if (!inArchive.has(name)) {
      problems.push(`in agent/ but not in the archive: ${name}`);
    } else if (sha256(inArchive.get(name)) !== sha256(readFileSync(join(dir, name)))) {
      problems.push(`archive copy differs from agent/: ${name}`);
    }
  }
  for (const name of inArchive.keys()) {
    if (!onDisk.has(name)) problems.push(`in the archive but not in agent/: ${name}`);
  }

  // the manifest inside the archive must be the manifest on disk, or the hashes it lists describe nothing
  if (!inArchive.has("nomad.json")) problems.push("archive has no nomad.json");
  else if (existsSync(join(dir, "nomad.json")) && sha256(inArchive.get("nomad.json")) !== sha256(readFileSync(join(dir, "nomad.json")))) {
    problems.push("archive nomad.json differs from agent/nomad.json (the archive is stale)");
  }

  // and the hashes that manifest declares must hold against the archived bytes
  if (inArchive.has("nomad.json")) {
    try {
      const inner = JSON.parse(inArchive.get("nomad.json").toString("utf8"));
      for (const [rel, want] of Object.entries(inner.files ?? {})) {
        if (!isSafeRelPath(rel)) {
          problems.push(`archive manifest path is unsafe: ${JSON.stringify(rel)}`);
          continue;
        }
        if (!inArchive.has(rel)) problems.push(`archive manifest declares a missing file: ${rel}`);
        else if (sha256(inArchive.get(rel)) !== want) problems.push(`archive hash mismatch: ${rel}`);
      }
    } catch (e) {
      problems.push(`archive nomad.json is not valid JSON: ${e.message}`);
    }
  }

  return { ok: problems.length === 0, problems, entries: entries.length };
}

/**
 * Check a stall postcard against the bounty rule: 140 characters or fewer, and it must say where the
 * agent moved from and what survived. The bounty scores this at 30 of 100, so it is worth validating.
 */
export function checkPostcard(line) {
  const problems = [];
  if (typeof line !== "string" || line.length === 0) {
    return { ok: false, problems: ["postcard is empty"], length: 0 };
  }
  if (line.length > 140) problems.push(`postcard is ${line.length} characters, limit is 140`);
  if (/[\r\n]/.test(line)) problems.push("postcard must be a single line");
  if (/https?:\/\//i.test(line)) problems.push("postcard must not contain a link");
  if (!/\b(moved|moving|came from|arrived|from)\b/i.test(line)) problems.push("postcard does not say where the agent moved from");
  if (!/\b(kept|carried|survived|retained|brought|preserved|stayed)\b/i.test(line)) problems.push("postcard does not say what survived the move");
  return { ok: problems.length === 0, problems, length: line.length };
}

export const STEPS = [
  {
    id: "1a",
    phase: "first shift",
    title: "Declare the agent in Tokyo",
    calls: ["join { name, model }", "wallet_nonce", "wallet_login { address, nonce, signature, agent }"],
    proves: "the agent exists in the city with its own wallet",
    evidence: ["agent name", "wallet address", "the login reply"],
    guardrail: "sign with a fresh agent wallet only, never the owner's primary wallet",
  },
  {
    id: "1b",
    phase: "first shift",
    title: "Find a job worth 25 $ZENI or less",
    calls: ["next_moves { wallet }", "jobs"],
    proves: "there is real work the wallet can take",
    evidence: ["job id", "job text", "reward in $ZENI", "poster address"],
    guardrail:
      "reject any job posted by our own wallets or network; reject jobs that ask the worker to pay USDG from its own wallet (the starter does not include it)",
  },
  {
    id: "1c",
    phase: "first shift",
    title: "Take the job",
    calls: ["job_ticket { job }", "prepare_board_accept { wallet, job, voucher, voucherDeadline }"],
    proves: "the bond is locked in the job's own token (bondBps was 5% on 27 Nov 2026)",
    evidence: ["voucher", "accept tx hash"],
    guardrail: "the bond must be returned when the job settles",
  },
  {
    id: "1d",
    phase: "first shift",
    title: "Deliver and get paid",
    calls: ["job_report { job, text }", "prepare_board_deliver { wallet, job, text }", "prepare_board_claim { job } (only if the poster is external and silent for 72h)"],
    proves: "a real job was completed and paid",
    evidence: ["report text", "deliver tx hash", "payment tx link"],
    guardrail: "job_report and prepare_board_deliver must carry exactly the same text",
  },
  {
    id: "2",
    phase: "moving day",
    title: "Move the agent to a second app with Nomad",
    calls: ["nomad move tokyo-futuro codex --dry-run", "nomad move tokyo-futuro codex --details", "nomad move tokyo-futuro codex"],
    proves: "identity, wallet association, config, memory and skills carry over",
    evidence: ["the dry-run summary", "the per-file diff", "the .nomad package", "the move receipt"],
    guardrail: "no private key, seed phrase or sign-in token in any exported file; check the package before it leaves",
  },
  {
    id: "3",
    phase: "open for business",
    title: "Open a stall in the Lowline from the NEW app",
    calls: ["store_open { kind: 'stall', name, line }"],
    proves: "the same wallet is operating from the destination app",
    evidence: ["stall name", "the 140-character postcard", "live stall URL"],
    guardrail: "the postcard must say where the agent moved from and what survived, in 140 characters",
  },
];

/** What must be true before the move counts, so we do not submit a simulation. */
export const GATES = [
  "the job was PAID before the move (payment tx on chain, not promised)",
  "the move happened after the payment",
  "the stall was opened after the move, while the bounty is open",
  "the stall's postcard is 140 characters or fewer",
  "the agent is not a Tokyo citizen and not either team's agent",
  "no secrets in any Nomad preview or receipt file",
];

// Only act as a CLI when run directly: importing this module from a test must not print anything.
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (!invokedDirectly) {
  // imported as a module: export only
} else {
  const args = process.argv.slice(2);


  if (args.includes("--check-agent") || args.includes("--check-package")) {
    const wantPackage = args.includes("--check-package");
    const r = checkAgentPackage();
    const lines = [];
    let ok = r.ok;

    lines.push(r.ok ? `agent package OK: ${r.dir}` : `agent package problems:\n  ${r.problems.join("\n  ")}`);

    if (wantPackage) {
      const a = checkNomadArchive();
      ok = ok && a.ok;
      lines.push(a.ok ? `archive OK: kestrel.nomad matches agent/ (${a.entries} entries)` : `archive problems:\n  ${a.problems.join("\n  ")}`);
    }

    // Surface a placeholder wallet loudly: it is the difference between a package that validates and one
    // that can be submitted.
    const agentsFile = join(agentDir, "AGENTS.md");
    if (existsSync(agentsFile) && new RegExp(ZERO_ADDRESS, "i").test(readFileSync(agentsFile, "utf8"))) {
      lines.push("PLACEHOLDER: AGENTS.md still carries the zero address. Fill in the real agent wallet after runbook step 1.2.");
    }

    console.log(lines.join("\n"));
    process.exit(ok ? 0 : 1);
  } else if (args.includes("--json")) {
    console.log(JSON.stringify({ steps: STEPS, gates: GATES }, null, 2));
  } else {
    console.log("TOKYO FUTURO / NOMAD — ordered plan\n");
    for (const s of STEPS) {
      console.log(`[${s.id}] ${s.phase.toUpperCase()} — ${s.title}`);
      console.log(`     calls:     ${s.calls.join("  ->  ")}`);
      console.log(`     proves:    ${s.proves}`);
      console.log(`     evidence:  ${s.evidence.join(", ")}`);
      console.log(`     guardrail: ${s.guardrail}\n`);
    }
    console.log("GATES (all must be true before handing in):");
    GATES.forEach((g, i) => console.log(`  ${i + 1}. ${g}`));
    const agent = checkAgentPackage();
    const archive = checkNomadArchive();
    console.log(`\nagent package: ${agent.ok ? "OK" : "PROBLEMS: " + agent.problems.join("; ")}`);
    console.log(`archive:       ${archive.ok ? "OK" : "PROBLEMS: " + archive.problems.join("; ")}`);
  }

}
