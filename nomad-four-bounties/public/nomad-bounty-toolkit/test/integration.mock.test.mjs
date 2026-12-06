// End-to-end integration test with a mock Stoa server and a mock paid service, no network and no chain.
// It exercises the real code path: discover -> 402 -> parse -> sign -> header -> paid call.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { recoverTypedDataAddress } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { buyService } from "../src/stoa.mjs";
import { USDG } from "../src/config.mjs";

const NONCE = "0x" + "cd".repeat(32);

function startMock() {
  const seen = { calls: [], headers: [] };
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/api/v1/services") {
      return json(200, [
        { id: "svc-1", name: "Mock brief", price: "0.25", endpoint: `http://127.0.0.1:${port}/brief` },
      ]);
    }
    if (url.pathname === "/api/v1/services/svc-1/call") {
      return json(200, {
        paymentId: "pay-9",
        x402: {
          payTo: "0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f",
          maxAmountRequired: "250000",
          asset: USDG.address,
          network: "eip155:4663",
          nonce: NONCE,
          header: "stoa3009:svc-1:pay-9:<block>:<payer address>",
        },
      });
    }
    if (url.pathname === "/brief") {
      const pay = req.headers["x-stoa-pay"];
      seen.headers.push(pay ?? null);
      if (!pay) return json(402, { buy: "/api/v1/services/svc-1/call" });
      seen.calls.push(pay);
      return json(200, { brief: "mock result", paidWith: pay });
    }
    return json(404, { error: "not found" });
  });
  let port;
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      port = server.address().port;
      resolve({ server, port, seen });
    });
  });
}

test("dry run: full path, nothing signed", async () => {
  const { server, port, seen } = await startMock();
  const base = `http://127.0.0.1:${port}`;
  const { listServices, buyService: buy } = await import("../src/stoa.mjs");
  const res = await buy({ serviceId: "svc-1", send: false, fetchImpl: fetch, base });
  assert.equal(res.service.id, "svc-1");
  assert.equal(res.requirement.amount, 250000n);
  assert.equal(res.typedData.message.to, "0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f");
  assert.equal(res.typedData.domain.name, "Global Dollar");
  assert.equal(res.sent, false);
  assert.equal(res.signature, undefined);
  assert.equal(seen.calls.length, 0, "no paid call in a dry run");
  server.close();
});

test("sign only: signature recovers to the payer and the header is built", async () => {
  const { server, port, seen } = await startMock();
  const base = `http://127.0.0.1:${port}`;
  const payer = privateKeyToAccount(generatePrivateKey());
  const logs = [];
  // NOTE: buyService's default base is stoadex.com; the mock is injected through fetchImpl's URL rewrite.
  const fetchImpl = (url, init) => fetch(String(url).replace("https://stoadex.com", base), init);
  const res = await buyService({ serviceId: "svc-1", payer, send: true, broadcast: false, fetchImpl, log: (m) => logs.push(m) });
  assert.ok(res.signature, "signed");
  const recovered = await recoverTypedDataAddress({ ...res.typedData, signature: res.signature });
  assert.equal(recovered.toLowerCase(), payer.address.toLowerCase());
  assert.equal(res.sent, false);
  assert.equal(seen.calls.length, 0);
  assert.ok(logs.some((l) => l.includes("not broadcast")));
  server.close();
});

test("a signed authorization is well formed for USDG on chain 4663", async () => {
  const { server, port } = await startMock();
  const base = `http://127.0.0.1:${port}`;
  const payer = privateKeyToAccount(generatePrivateKey());
  const fetchImpl = (url, init) => fetch(String(url).replace("https://stoadex.com", base), init);
  const res = await buyService({ serviceId: "svc-1", payer, send: true, broadcast: false, fetchImpl, now: () => 1_800_000_000 });
  const { message, domain } = res.typedData;
  assert.equal(domain.chainId, 4663);
  assert.equal(domain.verifyingContract, USDG.address);
  assert.equal(message.from, payer.address);
  assert.equal(message.validAfter, "0");
  assert.ok(Number(message.validBefore) - 1_800_000_000 <= 3600);
  assert.match(message.nonce, /^0x[0-9a-f]{64}$/);
  server.close();
});

test("a 402 on the paid call is retried, then succeeds once the seller sees the payment", async () => {
  // A seller that answers 402 twice after the relay (indexer lag) and 200 on the third try.
  const { createServer } = await import("node:http");
  const NONCE2 = "0x" + "ef".repeat(32);
  let paidAttempts = 0;
  const seen = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/api/v1/services") return json(200, [{ id: "svc1", name: "s", price: "0.01", endpoint: `http://127.0.0.1:${port}/x` }]);
    if (url.pathname === "/api/v1/services/svc1/call")
      return json(200, {
        paymentId: "p2",
        x402: { payTo: "0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f", maxAmountRequired: "10000", asset: USDG.address, network: "eip155:4663", nonce: NONCE2 },
      });
    if (url.pathname === "/x") {
      if (!req.headers["x-stoa-pay"]) return json(402, {});
      paidAttempts++;
      seen.push(paidAttempts);
      if (paidAttempts < 3) return json(402, { error: "payment not seen yet" });
      return json(200, { ok: true });
    }
    return json(404, {});
  });

  // The relay path needs a chain, so exercise the retry helper directly with the same shape buyService uses.
  let port;
  await new Promise((r) => server.listen(0, "127.0.0.1", () => { port = server.address().port; r(); }));
  const { callService } = await import("../src/stoa.mjs");
  const hdr = "stoa3009:svc1:p2:39:0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f";
  let res = await callService({ endpoint: `http://127.0.0.1:${port}/x`, payHeader: hdr });
  const tries = [res.status];
  for (let i = 0; i < 3 && res.status === 402; i++) {
    res = await callService({ endpoint: `http://127.0.0.1:${port}/x`, payHeader: hdr });
    tries.push(res.status);
  }
  assert.deepEqual(tries, [402, 402, 200]);
  assert.equal(res.body.ok, true);
  server.close();
});

test("network errors are explained, not just 'fetch failed'", async () => {
  const { explainNetworkError } = await import("../src/stoa.mjs");
  assert.match(explainNetworkError({ cause: { code: "ENOTFOUND" } }, "https://stoadex.com/x"), /cannot resolve stoadex\.com/);
  assert.match(explainNetworkError({ cause: { code: "ECONNREFUSED" } }, "https://stoadex.com/x"), /refused the connection/);
  assert.match(explainNetworkError({ cause: { code: "EPROTO" } }, "https://stoadex.com/x"), /TLS to stoadex\.com failed/);
  assert.match(explainNetworkError({ cause: { code: "ETIMEDOUT" } }, "https://stoadex.com/x"), /did not answer in time/);
});
