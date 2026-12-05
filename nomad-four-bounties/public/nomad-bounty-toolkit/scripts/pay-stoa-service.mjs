#!/usr/bin/env node
// Pay a Stoa agent service gaslessly with USDG (EIP-3009 / x402).
//
//   node scripts/pay-stoa-service.mjs --list
//   node scripts/pay-stoa-service.mjs --service <id> [--endpoint URL]          # dry run
//   SEND=1 node scripts/pay-stoa-service.mjs --service <id>                    # sign only
//   SEND=1 BROADCAST=1 node scripts/pay-stoa-service.mjs --service <id>        # sign + relay
//
// Keys come from the environment and are never written anywhere:
//   PAYER_PRIVATE_KEY    a wallet holding USDG on Robinhood Chain (needs no ETH)
//   RELAYER_PRIVATE_KEY  a wallet holding a little ETH (pays gas)
// or, for a demo with a throwaway wallet: --ephemeral
//
// Nothing irreversible happens without SEND=1, and nothing is broadcast without BROADCAST=1.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { listServices, buyService, explainNetworkError, STOA_BASE } from "../src/stoa.mjs";
import { fromUnits } from "../src/config.mjs";

function arg(name, fallback = undefined) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith("--") ? v : true;
}

const redact = (v) => (typeof v === "string" && v.length > 24 ? `${v.slice(0, 12)}…${v.slice(-6)}` : v);

function walletFromEnv(name, ephemeralKey) {
  const key = process.env[name];
  if (key && /^0x[0-9a-fA-F]{64}$/.test(key.trim())) return privateKeyToAccount(key.trim());
  if (ephemeralKey) return privateKeyToAccount(ephemeralKey);
  return null;
}

async function main() {
  if (arg("list")) {
    const services = await listServices();
    console.log(`${services.length} services listed by Stoa:\n`);
    for (const s of services.slice(0, 40)) {
      console.log(`  ${String(s.id).padEnd(28)} ${String(s.price ?? s.priceUsdg ?? "?").padStart(8)} USDG  ${s.name ?? ""}`);
      if (s.endpoint) console.log(`  ${" ".repeat(28)} ${s.endpoint}`);
    }
    return;
  }

  const serviceId = arg("service");
  if (!serviceId) {
    console.error("usage: --list | --service <id> [--endpoint URL] [--ephemeral]");
    process.exit(2);
  }

  const send = process.env.SEND === "1";
  const broadcast = process.env.BROADCAST === "1";
  const outDir = resolve(arg("out", "receipts"));

  // A private key is never printed, logged, or included in a receipt.
  const payer = walletFromEnv("PAYER_PRIVATE_KEY");
  const relayer = walletFromEnv("RELAYER_PRIVATE_KEY");

  console.log(`mode: ${broadcast ? "SIGN + BROADCAST" : send ? "SIGN ONLY" : "DRY RUN"}`);
  console.log(`payer: ${payer ? payer.address : "(none configured)"}`);
  console.log(`relayer: ${relayer ? relayer.address : "(none configured)"}\n`);

  const result = await buyService({
    serviceId,
    endpoint: typeof arg("endpoint") === "string" ? arg("endpoint") : undefined,
    payer,
    relayer,
    send,
    broadcast,
    log: (m) => console.log(`  · ${m}`),
  });

  const dir = resolve(outDir);
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/stoa-${serviceId}-${Date.now()}.json`;
  const safe = {
    at: new Date().toISOString(),
    mode: broadcast ? "broadcast" : send ? "signed" : "dry-run",
    payer: payer?.address ?? null,
    relayer: relayer?.address ?? null,
    service: result.service,
    requirement: {
      payTo: result.requirement.payTo,
      asset: result.requirement.asset,
      network: result.requirement.network,
      amountUnits: result.requirement.amount.toString(),
      amountUsdg: fromUnits(result.requirement.amount),
      nonce: result.requirement.nonce,
      domain: result.requirement.domain,
    },
    typedData: result.typedData,
    signature: result.signature ? redact(result.signature) : null,
    txHash: result.txHash,
    receipt: result.receipt ?? null,
    header: result.header,
    responseStatus: result.response?.status ?? null,
    responseBody: result.response?.body ?? null,
  };
  writeFileSync(file, JSON.stringify(safe, null, 2));
  console.log(`\nreceipt written to ${file}`);
  console.log(`typed data to sign:\n${JSON.stringify(result.typedData, null, 2)}`);

  if (result.txHash) {
    console.log(`\ntx: https://robinhoodchain.blockscout.com/tx/${result.txHash}`);
  }
  if (result.response) {
    console.log(`\nservice answered HTTP ${result.response.status}:`);
    console.log(JSON.stringify(result.response.body, null, 2).slice(0, 4000));
  }
}

main().catch((e) => {
  const hint = /fetch failed|network|ECONN|ENOTFOUND|EAI_AGAIN|TLS|SSL|timeout/i.test(String(e.message))
    ? explainNetworkError(e, STOA_BASE)
    : null;
  console.error(`\nfailed: ${hint ?? e.message}`);
  if (process.env.DEBUG) console.error(e);
  process.exit(1);
});
