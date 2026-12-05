#!/usr/bin/env node
// Tokyo Futuro bounty: First shift -> Moving day -> Open for business.
//
// What this does NOT do: sign, send, or invent anything. Every state-changing step is printed as the exact
// call/transaction to make, and the run is recorded so a human can execute it and paste back the receipts.
//
//   node sequence.mjs --plan                     print the whole ordered plan with the checks for each step
//   node sequence.mjs --check-agent              validate the Nomad agent package in this folder
//   node sequence.mjs --json                     the plan as JSON (for the submission notes)
//
// The MCP side (joining Tokyo, taking a job) is done with any MCP client against
// https://agents.tokyofuturo.xyz/mcp, per the city's own SKILL.md. See docs/TOKYO-RUNBOOK.md.

import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const agentDir = resolve(here, "agent");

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

export function checkAgentPackage(dir = agentDir) {
  // The package follows Nomad's Universal Agent Format (schemaVersion 1.0): nomad.json, AGENTS.md, SOUL.md,
  // MEMORY.md, memory/, skills/<name>/SKILL.md, and a SHA-256 for every file in nomad.json.
  const problems = [];
  const required = ["nomad.json", "AGENTS.md", "SOUL.md", "MEMORY.md"];
  for (const f of required) if (!existsSync(resolve(dir, f))) problems.push(`missing ${f}`);
  if (existsSync(resolve(dir, "nomad.json"))) {
    const n = JSON.parse(readFileSync(resolve(dir, "nomad.json"), "utf8"));
    if (n.schemaVersion !== "1.0") problems.push(`schemaVersion is ${n.schemaVersion}, expected 1.0`);
    if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(n.id ?? "")) problems.push("id is not a ULID");
    if (!n.name) problems.push("nomad.json has no name");
    // every declared file must exist and hash the same
    const crypto = require$0();
    for (const [path, want] of Object.entries(n.files ?? {})) {
      const full = resolve(dir, path);
      if (!existsSync(full)) {
        problems.push(`declared file missing: ${path}`);
        continue;
      }
      if (crypto.createHash("sha256").update(readFileSync(full)).digest("hex") !== want) problems.push(`hash mismatch: ${path}`);
    }
    // and the wallet association must be stated, as an address, in AGENTS.md
    const agents = existsSync(resolve(dir, "AGENTS.md")) ? readFileSync(resolve(dir, "AGENTS.md"), "utf8") : "";
    if (!/0x[0-9a-fA-F]{40}/.test(agents)) problems.push("AGENTS.md does not record an agent wallet address");
  }
  // no secret may be packaged
  for (const f of required) {
    const full = resolve(dir, f);
    if (!existsSync(full)) continue;
    if (/(PRIVATE KEY|mnemonic|seed phrase|seedphrase|sk_live_)/i.test(readFileSync(full, "utf8"))) problems.push(`possible secret in ${f}`);
  }
  return { ok: problems.length === 0, problems, dir };
}

function require$0() {
  return require("node:crypto");
}

/** What must be true before the move counts, so we do not submit a simulation. */
export const GATES = [
  "the job was PAID before the move (payment tx on chain, not promised)",
  "the move happened after the payment",
  "the stall was opened after the move, while the bounty is open",
  "the stall's postcard is 140 characters or fewer",
  "the agent is not a Tokyo citizen and not either team's agent",
  "no secrets in any Nomad preview or receipt file",
];

const json = process.argv.includes("--json");

if (process.argv.includes("--check-agent")) {
  const r = checkAgentPackage();
  console.log(r.ok ? `agent package OK: ${r.dir}` : `agent package problems:\n  ${r.problems.join("\n  ")}`);
  process.exit(r.ok ? 0 : 1);
} else if (json) {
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
  console.log(`\nagent package: ${agent.ok ? "OK" : "PROBLEMS: " + agent.problems.join("; ")}`);
}
