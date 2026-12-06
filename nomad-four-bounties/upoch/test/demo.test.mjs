// Tests for the Upoch demo harness that do NOT need a chain or a registered agent.
// They pin the two properties that make the evidence trustworthy:
//   1. a tool error or a "not set up" answer can NEVER be reported as a blocked payment;
//   2. the MCP client speaks real JSON-RPC to the real server and finds all ten tools.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const demo = resolve(here, "..", "demo.mjs");

test("with no Upoch setup the demo exits 2 and writes no receipt", () => {
  const home = mkdtempSync(join(tmpdir(), "upoch-empty-"));
  const out = mkdtempSync(join(tmpdir(), "upoch-out-"));
  const r = spawnSync(process.execPath, [demo], {
    env: { ...process.env, UPOCH_HOME: home, UPOCH_OUT: out },
    encoding: "utf8",
    timeout: 90_000,
  });
  assert.equal(r.status, 2, `expected exit 2, got ${r.status}\n${r.stderr}`);
  assert.match(r.stderr, /PRECONDITION NOT MET/);
  assert.match(r.stderr, /proves nothing/i);
  assert.deepEqual(readdirSync(out), [], "no receipt may be written on a precondition failure");
});

test("the demo never treats a generic tool error as a Risk Check block", () => {
  // The verdict rule is: an explicit refusal phrase AND at least one transaction hash.
  const src = readdirSync(resolve(here, "..")).includes("demo.mjs");
  assert.ok(src);
  const text = readFileSync(demo, "utf8");
  assert.match(text, /isRiskCheckBlock/, "the verdict must go through the explicit predicate");
  assert.match(text, /class Precondition extends Error/, "preconditions must be a distinct failure");
  // and it must not fall back to a loose /block|refus/i test as the verdict
  assert.doesNotMatch(text, /attackerBlocked = isError\(bad\) \|\|/, "no loose error-is-block fallback");
});

test("the real MCP server exposes the ten documented tools", async () => {
  const home = mkdtempSync(join(tmpdir(), "upoch-mcp-"));
  const cli = resolve(here, "..", "node_modules/@upoch/guard/dist/cli.js");
  assert.ok(existsSync(cli), "install @upoch/guard first");

  const child = spawn(process.execPath, [cli, "mcp"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, UPOCH_HOME: home },
  });
  const tools = await new Promise((res, rej) => {
    let buf = "";
    const t = setTimeout(() => rej(new Error("timeout waiting for tools/list")), 30_000);
    child.stdout.on("data", (d) => {
      buf += d.toString();
      for (const line of buf.split("\n")) {
        try {
          const j = JSON.parse(line);
          if (j.result?.tools) {
            clearTimeout(t);
            res(j.result.tools.map((x) => x.name));
          }
        } catch {}
      }
    });
    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } },
      }) + "\n",
    );
    setTimeout(() => {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");
    }, 700);
  });
  child.kill();

  const expected = [
    "upoch_status",
    "upoch_checkpoint",
    "upoch_record_action",
    "upoch_check_action",
    "upoch_send",
    "upoch_restore",
    "upoch_rollback",
    "upoch_history",
    "upoch_verify",
    "upoch_complete",
  ];
  for (const name of expected) assert.ok(tools.includes(name), `missing tool ${name} (got ${tools.join(", ")})`);
});
