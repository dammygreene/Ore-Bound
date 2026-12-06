import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRequirement, typedDataFor, checkWindow, buildStoaPayHeader, PaymentRequirementError } from "../src/x402.mjs";
import { toUnits, fromUnits, USDG } from "../src/config.mjs";

const NONCE = "0x" + "ab".repeat(32);
const PAYTO = "0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f";

const good = () => ({
  x402: {
    payTo: PAYTO,
    maxAmountRequired: "250000",
    asset: USDG.address,
    network: "eip155:4663",
    nonce: NONCE,
    header: "stoa3009:svc-1:pay-9:<block>:<payer address>",
    sign: {
      domain: { name: "Global Dollar", version: "1", chainId: 4663, verifyingContract: USDG.address },
      message: { from: null, to: PAYTO, value: "250000", validAfter: "0", validBefore: null, nonce: NONCE },
    },
  },
});

test("parses and normalises a documented Stoa 402 body", () => {
  const r = parseRequirement(good());
  assert.equal(r.payTo, PAYTO);
  assert.equal(r.amount, 250000n);
  assert.equal(r.chainId, 4663);
  assert.equal(r.network, "eip155:4663");
  assert.equal(r.domain.name, "Global Dollar");
  assert.equal(r.domain.version, "1");
  assert.equal(r.nonce, NONCE);
});

test("fills the documented domain when the service omits it", () => {
  const body = good();
  delete body.x402.sign;
  const r = parseRequirement(body);
  assert.equal(r.domain.name, "Global Dollar");
  assert.equal(r.domain.verifyingContract, USDG.address);
  assert.equal(r.domain.chainId, 4663);
});

test("refuses a wrong chain id", () => {
  const body = good();
  body.x402.network = "eip155:1";
  assert.throws(() => parseRequirement(body), /not eip155:4663/);
});

test("refuses a token that is not USDG", () => {
  const body = good();
  body.x402.asset = "0x1111111111111111111111111111111111111111";
  assert.throws(() => parseRequirement(body), /is not USDG/);
});

test("refuses a malformed nonce, amount or payTo", () => {
  for (const mutate of [
    (b) => (b.x402.nonce = "0x1234"),
    (b) => (b.x402.maxAmountRequired = "2.5"),
    (b) => (b.x402.maxAmountRequired = "0"),
    (b) => (b.x402.payTo = "0xnothex"),
    (b) => (b.x402 = undefined),
  ]) {
    const body = good();
    mutate(body);
    assert.throws(() => parseRequirement(body), PaymentRequirementError);
  }
});

test("refuses a domain whose version or contract disagrees with the docs", () => {
  let body = good();
  body.x402.sign.domain.version = "2";
  assert.throws(() => parseRequirement(body), /version/);
  body = good();
  body.x402.sign.domain.verifyingContract = PAYTO;
  assert.throws(() => parseRequirement(body), /verifyingContract/);
});

test("the EIP-712 payload is the standard TransferWithAuthorization shape", () => {
  const r = parseRequirement(good());
  const typed = typedDataFor({
    domain: r.domain,
    message: { from: PAYTO, to: PAYTO, value: "250000", validAfter: "0", validBefore: "9999999999", nonce: NONCE },
  });
  assert.equal(typed.primaryType, "TransferWithAuthorization");
  assert.deepEqual(
    typed.types.TransferWithAuthorization.map((f) => `${f.name}:${f.type}`),
    ["from:address", "to:address", "value:uint256", "validAfter:uint256", "validBefore:uint256", "nonce:bytes32"],
  );
  assert.deepEqual(Object.keys(typed.types).sort(), ["EIP712Domain", "TransferWithAuthorization"]);
});

test("the one-hour window rule is enforced both ways", () => {
  const now = 1_800_000_000;
  assert.equal(checkWindow({ validAfter: "0", validBefore: String(now + 3600), nowSeconds: now }), true);
  assert.throws(() => checkWindow({ validAfter: "0", validBefore: String(now + 3601), nowSeconds: now }), /one hour/);
  assert.throws(() => checkWindow({ validAfter: "0", validBefore: String(now - 1), nowSeconds: now }), /passed/);
  assert.throws(() => checkWindow({ validAfter: String(now + 10), validBefore: String(now + 100), nowSeconds: now }), /future/);
});

test("X-Stoa-Pay header follows the documented template or the documented format", () => {
  const r = parseRequirement(good());
  const h = buildStoaPayHeader({ requirement: r, serviceId: "svc-1", paymentId: "pay-9", blockNumber: 42, payer: PAYTO });
  assert.equal(h, "stoa3009:svc-1:pay-9:42:" + PAYTO);
  const noTemplate = parseRequirement(good());
  delete noTemplate.headerTemplate;
  assert.equal(
    buildStoaPayHeader({ requirement: noTemplate, serviceId: "s", paymentId: "p", blockNumber: 7, payer: PAYTO }),
    `stoa3009:s:p:7:${PAYTO}`,
  );
});

test("USDG units are 6 decimals", () => {
  assert.equal(toUnits("0.25"), 250000n);
  assert.equal(toUnits("1"), 1000000n);
  assert.equal(fromUnits(250000n), "0.250000");
  assert.throws(() => toUnits("0.0000001"));
});

// Regression: the live Stoa /call endpoint returns x402.header as an OBJECT, not a string.
// Observed 2026-12-06 on GET https://stoadex.com/api/v1/services/ed1bd215/call :
//   "header": { "X-Stoa-Pay": "stoa3009:ed1bd215:77b15de225c6a5be:131246156:" }
// Before the fix the object was ignored and the hardcoded fallback silently replaced the
// seller's own template.
test("accepts the live object shape of x402.header and honours the seller's template", () => {
  const body = good();
  delete body.x402.header;
  body.x402.header = { "X-Stoa-Pay": "stoa3009:<service id>:<payment id>:<block>:<payer address>" };
  const r = parseRequirement(body);
  assert.equal(r.headerTemplate, "stoa3009:<service id>:<payment id>:<block>:<payer address>");
  assert.equal(
    buildStoaPayHeader({ requirement: r, serviceId: "svc-1", paymentId: "pay-9", blockNumber: 42, payer: PAYTO }),
    `stoa3009:svc-1:pay-9:42:${PAYTO}`,
  );
});

test("a non-string, non-object x402.header falls back instead of throwing", () => {
  const body = good();
  body.x402.header = 12345;
  const r = parseRequirement(body);
  assert.equal(r.headerTemplate, null);
  assert.equal(
    buildStoaPayHeader({ requirement: r, serviceId: "s", paymentId: "p", blockNumber: 7, payer: PAYTO }),
    `stoa3009:s:p:7:${PAYTO}`,
  );
});

// Regression: the live endpoint sends a template that is already expanded except for the payer,
// e.g. "stoa3009:ed1bd215:77b15de225c6a5be:131246156:" (trailing colon). Substituting placeholders
// alone left the payer blank, so the X-Stoa-Pay header would not identify the payer at all.
test("appends the payer when the live template is pre-expanded with a blank payer field", () => {
  const body = good();
  delete body.x402.header;
  body.x402.header = { "X-Stoa-Pay": "stoa3009:ed1bd215:77b15de225c6a5be:131246156:" };
  const r = parseRequirement(body);
  assert.equal(
    buildStoaPayHeader({ requirement: r, serviceId: "ed1bd215", paymentId: "77b15de225c6a5be", blockNumber: 131246156, payer: PAYTO }),
    `stoa3009:ed1bd215:77b15de225c6a5be:131246156:${PAYTO}`,
  );
});

test("does not double-append when the live template already carries the payer", () => {
  const body = good();
  delete body.x402.header;
  body.x402.header = { "X-Stoa-Pay": "stoa3009:svc-1:pay-9:42:0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f" };
  const r = parseRequirement(body);
  assert.equal(
    buildStoaPayHeader({ requirement: r, serviceId: "svc-1", paymentId: "pay-9", blockNumber: 42, payer: PAYTO }),
    "stoa3009:svc-1:pay-9:42:0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f",
  );
});
