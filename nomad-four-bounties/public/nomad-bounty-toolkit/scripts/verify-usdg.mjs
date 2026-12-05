#!/usr/bin/env node
// Verify the USDG contract on Robinhood Chain against the documented constants BEFORE any payment.
// Exits non-zero if anything disagrees, so a wrong domain can never be signed against.
//
//   node scripts/verify-usdg.mjs [--rpc https://rpc.robinhood.com]
import { createPublicClient, http, hashDomain, getAddress } from "viem";
import { USDG, ROBINHOOD_CHAIN, USDG_ABI, USDG_DOMAIN_TYPES } from "../src/config.mjs";
import { chain } from "../src/stoa.mjs";

const rpcIdx = process.argv.indexOf("--rpc");
const rpc = rpcIdx !== -1 ? process.argv[rpcIdx + 1] : ROBINHOOD_CHAIN.rpcUrls[0];

const client = createPublicClient({ chain, transport: http(rpc) });

const read = (functionName, args = []) =>
  client.readContract({ address: USDG.address, abi: USDG_ABI, functionName, args });

const [name, symbol, decimals, onchainSeparator, chainId] = await Promise.all([
  read("name"),
  read("symbol"),
  read("decimals"),
  read("DOMAIN_SEPARATOR"),
  client.getChainId(),
]);

const localDomain = {
  name: USDG.eip712.name,
  version: USDG.eip712.version,
  chainId: ROBINHOOD_CHAIN.id,
  verifyingContract: USDG.address,
};
const localSeparator = hashDomain({ domain: localDomain, types: USDG_DOMAIN_TYPES });

const checks = [
  ["chain id", chainId === ROBINHOOD_CHAIN.id, `node says ${chainId}, expected ${ROBINHOOD_CHAIN.id}`],
  ["symbol", symbol === "USDG", `contract says ${symbol}`],
  ["decimals", Number(decimals) === 6, `contract says ${decimals}`],
  ["name", name === USDG.eip712.name, `contract says ${name}`],
  ["domain separator", onchainSeparator.toLowerCase() === localSeparator.toLowerCase(), `${onchainSeparator} vs ${localSeparator}`],
];

let ok = true;
for (const [what, pass, detail] of checks) {
  console.log(`${pass ? "OK  " : "FAIL"} ${what}${pass ? "" : `: ${detail}`}`);
  if (!pass) ok = false;
}
console.log(`\ncontract ${getAddress(USDG.address)} on ${rpc}`);
console.log(ok ? "USDG constants verified against chain." : "USDG constants DO NOT match the chain. Do not sign.");
process.exit(ok ? 0 : 1);
