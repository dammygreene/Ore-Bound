#!/usr/bin/env node
// Check everything that can be checked WITHOUT spending money or signing anything.
// Run this after `npm install` and before the first real payment.
//
//   node scripts/preflight.mjs
//   node scripts/preflight.mjs --service <id>     also ask that service for its 402 and validate the requirement
//
// Exit 0 only when every check passes. Any FAIL means: do not pay yet.

import { privateKeyToAccount } from "viem/accounts";
import { createPublicClient, http, formatEther, formatUnits } from "viem";
import { ROBINHOOD_CHAIN, USDG, USDG_ABI, USDG_DOMAIN_TYPES, fromUnits } from "../src/config.mjs";
import { chain, listServices, requestPayment, explainNetworkError, STOA_BASE } from "../src/stoa.mjs";
import { parseRequirement } from "../src/x402.mjs";
import { hashDomain } from "viem";

const results = [];
const record = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};

const svcIdx = process.argv.indexOf("--service");
const serviceId = svcIdx !== -1 ? process.argv[svcIdx + 1] : null;
const rpc = ROBINHOOD_CHAIN.rpcUrls[0];

// -- 1. local configuration -------------------------------------------------
record("chain id constant", ROBINHOOD_CHAIN.id === 4663, String(ROBINHOOD_CHAIN.id));
record("USDG address is 20 bytes", /^0x[0-9a-fA-F]{40}$/.test(USDG.address), USDG.address);
record("USDG decimals are 6", USDG.decimals === 6, String(USDG.decimals));
record("domain name/version", USDG.eip712.name === "Global Dollar" && USDG.eip712.version === "1", `${USDG.eip712.name}/${USDG.eip712.version}`);
record("local domain separator", hashDomain({ domain: { ...USDG.eip712, chainId: 4663, verifyingContract: USDG.address }, types: USDG_DOMAIN_TYPES }).startsWith("0x"));

// -- 2. wallets -------------------------------------------------------------
function loadKey(name) {
  const raw = process.env[name];
  if (!raw) return { name, present: false };
  if (!/^0x[0-9a-fA-F]{64}$/.test(raw.trim())) return { name, present: true, valid: false };
  try {
    return { name, present: true, valid: true, account: privateKeyToAccount(raw.trim()) };
  } catch (e) {
    return { name, present: true, valid: false, error: e.message };
  }
}
const payer = loadKey("PAYER_PRIVATE_KEY");
const relayer = loadKey("RELAYER_PRIVATE_KEY");
for (const w of [payer, relayer]) {
  if (!w.present) record(`${w.name}`, true, "not set (fine for a dry run; required to pay)");
  else if (!w.valid) record(`${w.name}`, false, "present but not a 32-byte hex key");
  else record(`${w.name}`, true, `${w.account.address}`);
}
if (payer.present && relayer.present && payer.account && relayer.account) {
  record("payer and relayer are different wallets", payer.account.address !== relayer.account.address, "key separation");
}

// -- 3. network: Stoa ------------------------------------------------------
let client = null;
try {
  client = createPublicClient({ chain, transport: http(rpc, { timeout: 15_000, retryCount: 1 }) });
} catch (e) {
  record("rpc client", false, e.message);
}

const servicesIdx = results.length;
try {
  const services = await listServices();
  record("stoadex.com reachable, service list returned", services.length > 0, `${services.length} services`);
  if (serviceId) {
    const s = services.find((x) => String(x.id) === String(serviceId));
    record(`service ${serviceId} is listed`, Boolean(s), s ? `${s.price ?? s.priceUsdg ?? "?"} USDG · ${s.endpoint}` : "not found");
    if (s) {
      const pay = await requestPayment({ serviceId });
      record("payment request returned 2xx", pay.status >= 200 && pay.status < 300, `HTTP ${pay.status}`);
      try {
        const req = parseRequirement(pay.body);
        record("402 requirement parses and validates", true, `${fromUnits(req.amount)} USDG to ${req.payTo}`);
        record("amount is positive and sane", req.amount > 0n && req.amount < 10_000_000_000n, fromUnits(req.amount));
      } catch (e) {
        record("402 requirement parses and validates", false, e.message);
      }
    }
  }
} catch (e) {
  record("stoadex.com reachable", false, explainNetworkError(e, STOA_BASE));
}

// -- 4. network: chain -----------------------------------------------------
if (client) {
  try {
    const chainId = await client.getChainId();
    record("rpc reports chain 4663", chainId === 4663, String(chainId));
    const [name, symbol, decimals, onchainSep] = await Promise.all([
      client.readContract({ address: USDG.address, abi: USDG_ABI, functionName: "name" }),
      client.readContract({ address: USDG.address, abi: USDG_ABI, functionName: "symbol" }),
      client.readContract({ address: USDG.address, abi: USDG_ABI, functionName: "decimals" }),
      client.readContract({ address: USDG.address, abi: USDG_ABI, functionName: "DOMAIN_SEPARATOR" }),
    ]);
    record("USDG.symbol()", symbol === "USDG", symbol);
    record("USDG.decimals()", Number(decimals) === 6, String(decimals));
    record("USDG.name()", name === USDG.eip712.name, name);
    const local = hashDomain({ domain: { ...USDG.eip712, chainId: 4663, verifyingContract: USDG.address }, types: USDG_DOMAIN_TYPES });
    record("USDG.DOMAIN_SEPARATOR() matches the documented domain", onchainSep.toLowerCase() === local.toLowerCase(), onchainSep);

    if (payer.account) {
      const bal = await client.readContract({ address: USDG.address, abi: USDG_ABI, functionName: "balanceOf", args: [payer.account.address] });
      record("payer holds USDG", bal > 0n, `${formatUnits(bal, 6)} USDG`);
      const eth = await client.getBalance({ address: payer.account.address });
      record("payer holds no ETH (gasless is meaningful)", eth === 0n, `${formatEther(eth)} ETH`);
    }
    if (relayer.account) {
      const eth = await client.getBalance({ address: relayer.account.address });
      record("relayer holds ETH for gas", eth > 0n, `${formatEther(eth)} ETH`);
    }
  } catch (e) {
    record("rpc reachable and USDG readable", false, explainNetworkError(e?.cause ?? e, rpc));
  }
}

// -- 5. verdict ------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) {
  console.log("\nDO NOT PAY YET. Fix the FAILs above.");
  process.exit(1);
}
console.log("Preflight clean. Next: node scripts/pay-stoa-service.mjs --service <id>  (dry run)");
