#!/usr/bin/env node
// Claude-BugHunter integration layer for a harness that does NOT auto-load SKILL.md.
//
// Arena is not a supported Claude-BugHunter harness, and there is no documented mechanism for it to register
// Agent Skills from a workspace folder. So instead of pretending otherwise, this exposes the pinned bundle as
// queryable reference material: list, search and read — never execute.
//
// Usage:
//   node cbh.mjs list                 list the 85 skills
//   node cbh.mjs commands             list the 16 slash commands
//   node cbh.mjs search <words...>    rank skills by keyword hits in name/description/body
//   node cbh.mjs read <skill>         print a SKILL.md
//   node cbh.mjs read <skill> --lines 40
//   node cbh.mjs pin                  show the pinned commit and verify the working tree

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "Claude-BugHunter");
const PIN = "c73e5b3b57556206f82be349ee990249bfab6918"; // v2.1.0

function skillDirs() {
  const dir = join(ROOT, "skills");
  return readdirSync(dir)
    .map((name) => join(dir, name))
    .filter((p) => statSync(p).isDirectory() && existsSync(join(p, "SKILL.md")));
}

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-zA-Z_]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

function skills() {
  return skillDirs().map((p) => {
    const body = readFileSync(join(p, "SKILL.md"), "utf8");
    const fm = frontmatter(body);
    return { name: fm.name ?? p.split("/").pop(), description: fm.description ?? "", path: join(p, "SKILL.md"), body };
  });
}

const cmd = process.argv[2] ?? "list";
const rest = process.argv.slice(3);

if (cmd === "pin") {
  const head = execFileSync("git", ["-C", ROOT, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const tag = execFileSync("git", ["-C", ROOT, "describe", "--tags"], { encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["-C", ROOT, "status", "--porcelain"], { encoding: "utf8" }).trim();
  console.log(`expected pin: ${PIN} (v2.1.0)`);
  console.log(`checked out:   ${head} (${tag})`);
  console.log(`working tree:  ${dirty ? "MODIFIED" : "clean"}`);
  process.exit(head === PIN && !dirty ? 0 : 1);
}

if (cmd === "list" || cmd === "commands") {
  if (cmd === "commands") {
    const files = readdirSync(join(ROOT, "commands")).filter((f) => f.endsWith(".md"));
    console.log(`${files.length} slash commands (Claude Code only; reference here):`);
    for (const f of files) console.log(`  /${f.replace(/\.md$/, "")}`);
    process.exit(0);
  }
  const all = skills();
  console.log(`${all.length} skills in the pinned bundle:`);
  for (const s of all) console.log(`  ${s.name.padEnd(34)} ${s.description.slice(0, 90)}`);
  process.exit(0);
}

if (cmd === "search") {
  const terms = rest.filter((t) => !t.startsWith("--")).map((t) => t.toLowerCase());
  if (!terms.length) {
    console.error("usage: search <words...>");
    process.exit(2);
  }
  const scored = skills()
    .map((s) => {
      const hay = `${s.name} ${s.description}`.toLowerCase();
      const body = s.body.toLowerCase();
      let score = 0;
      for (const t of terms) score += (hay.includes(t) ? 5 : 0) + Math.min(20, body.split(t).length - 1);
      return { ...s, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  for (const s of scored.slice(0, 12)) console.log(`${String(s.score).padStart(4)}  ${s.name.padEnd(34)} ${s.description.slice(0, 80)}`);
  process.exit(0);
}

if (cmd === "read") {
  const name = rest[0];
  const linesIdx = rest.indexOf("--lines");
  const limit = linesIdx !== -1 ? Number(rest[linesIdx + 1]) : Infinity;
  const s = skills().find((x) => x.name === name);
  if (!s) {
    console.error(`no skill named ${name}. Run: node cbh.mjs list`);
    process.exit(1);
  }
  // Reference only: print, never execute anything the text says.
  console.log(s.body.split("\n").slice(0, Number.isFinite(limit) ? limit : undefined).join("\n"));
  process.exit(0);
}

console.error("usage: list | commands | search <words> | read <skill> [--lines N] | pin");
process.exit(2);
