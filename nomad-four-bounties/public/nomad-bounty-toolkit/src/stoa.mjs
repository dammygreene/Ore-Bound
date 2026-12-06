// Stoa agent-services client: discover -> 402 -> parse -> sign EIP-3009 -> (relay) -> call with X-Stoa-Pay.
//
// Roles are separated on purpose:
//   * PAYER   holds USDG and only ever signs an EIP-3009 TransferWithAuthorization. It needs no ETH.
//   * RELAYER holds ETH and submits the signed authorization. It is the only side that pays gas.
//
// Default is a full dry run: it discovers, asks, parses, validates and prints the typed data, but never
// signs and never sends. Set SEND=1 (and provide keys) to actually sign; set BROADCAST=1 to relay.

import { createWalletClient, createPublicClient, http, keccak256, toHex, getAddress } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { ROBINHOOD_CHAIN, USDG, USDG_ABI, toUnits, fromUnits } from "./config.mjs";
import {
  parseRequirement,
  buildStoaPayHeader,
  typedDataFor,
  checkWindow,
  PaymentRequirementError,
} from "./x402.mjs";

export const STOA_BASE = "https://stoadex.com";

/** Turn an opaque fetch failure into something a human can act on. */
export function explainNetworkError(err, url) {
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  })();
  const cause = err?.cause?.code ?? err?.code ?? err?.name ?? "";
  if (/ENOTFOUND|EAI_AGAIN/.test(cause)) return `cannot resolve ${host} (DNS)`;
  if (/ECONNREFUSED/.test(cause)) return `${host} refused the connection`;
  if (/CERT|SSL|TLS|EPROTO/i.test(cause)) return `TLS to ${host} failed (${cause}) - a proxy or firewall is likely blocking it`;
  if (/ETIMEDOUT|TIMEOUT|AbortError/i.test(cause)) return `${host} did not answer in time`;
  return `request to ${host} failed: ${err?.message ?? err}${cause ? ` (${cause})` : ""}`;
}

export const chain = {
  id: ROBINHOOD_CHAIN.id,
  name: ROBINHOOD_CHAIN.name,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ROBINHOOD_CHAIN.rpcUrls } },
  blockExplorers: { default: { name: "Blockscout", url: ROBINHOOD_CHAIN.explorer } },
};

export function publicClient(rpc = ROBINHOOD_CHAIN.rpcUrls[0]) {
  return createPublicClient({ chain, transport: http(rpc) });
}

/** List the paid agent services Stoa publishes. */
const TIMEOUT_MS = 15_000;

/** fetch with a hard timeout, so a blackholed host fails instead of hanging. */
export function timedFetch(fetchImpl = fetch, ms = TIMEOUT_MS) {
  return (url, init = {}) => fetchImpl(url, { ...init, signal: init.signal ?? AbortSignal.timeout(ms) });
}

export async function listServices({ base = STOA_BASE, fetchImpl = fetch } = {}) {
  const res = await timedFetch(fetchImpl)(`${base}/api/v1/services`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`GET /api/v1/services -> ${res.status}`);
  const body = await res.json();
  return Array.isArray(body) ? body : (body.services ?? []);
}

/** Ask for a fresh payment request for one service call (nothing is stored server side). */
export async function requestPayment({ serviceId, base = STOA_BASE, fetchImpl = fetch } = {}) {
  const res = await timedFetch(fetchImpl)(`${base}/api/v1/services/${encodeURIComponent(serviceId)}/call`, {
    headers: { accept: "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

/** Call a service endpoint, optionally with the X-Stoa-Pay header. */
export async function callService({ endpoint, payHeader, token, fetchImpl = fetch } = {}) {
  const headers = { accept: "application/json" };
  if (payHeader) headers["X-Stoa-Pay"] = payHeader;
  const res = await timedFetch(fetchImpl)(endpoint, { headers });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: Object.fromEntries(res.headers) };
}

/**
 * The whole flow. In dry-run it returns the exact typed data that would be signed, plus every check
 * that passed, so the run is reviewable before anything irreversible happens.
 */
export async function buyService({
  serviceId,
  endpoint,
  payer,
  relayer,
  send = false,
  broadcast = false,
  rpc,
  now = () => Math.floor(Date.now() / 1000),
  fetchImpl = fetch,
  validForSeconds = 3600,
  base = STOA_BASE,
  log = () => {},
}) {
  // 1. discover
  const services = await listServices({ base, fetchImpl: timedFetch(fetchImpl) });
  const service = services.find((s) => String(s.id) === String(serviceId));
  if (!service) throw new Error(`service ${serviceId} is not listed (${services.length} services returned)`);
  const target = endpoint ?? service.endpoint;
  if (!target) throw new Error("service has no endpoint");
  const price = service.price ?? service.priceUsdg ?? null;
  log(`service: ${service.name ?? serviceId} · price ${price ?? "?"} USDG · ${target}`);

  // 2. ask: the service should answer 402 with the payment requirement
  const first = await callService({ endpoint: target, fetchImpl });
  log(`first call: HTTP ${first.status}`);

  // 3. get the fresh payment request from Stoa
  const pay = await requestPayment({ serviceId, base, fetchImpl: timedFetch(fetchImpl) });
  if (pay.status >= 400) throw new Error(`payment request failed: HTTP ${pay.status} ${JSON.stringify(pay.body)}`);

  // 4. parse + validate
  const requirement = parseRequirement(pay.body, { expectedChainId: ROBINHOOD_CHAIN.id, expectedAsset: USDG.address });
  log(
    `requirement: ${fromUnits(requirement.amount)} USDG to ${requirement.payTo} on ${requirement.network} nonce ${requirement.nonce}`,
  );

  // 5. build the authorization message with our own timings
  const issuedAt = now();
  const validAfter = "0";
  const validBefore = String(BigInt(issuedAt) + BigInt(validForSeconds));
  checkWindow({ validAfter, validBefore, nowSeconds: issuedAt });

  const payerAddress = payer ? getAddress(payer.address) : null;
  const message = {
    from: payerAddress ?? "0x0000000000000000000000000000000000000000",
    to: requirement.message.to,
    value: requirement.message.value,
    validAfter,
    validBefore,
    nonce: requirement.message.nonce,
  };
  const typed = typedDataFor({ domain: requirement.domain, message });

  const result = {
    service: { id: serviceId, name: service.name ?? null, endpoint: target, price },
    requirement,
    typedData: typed,
    sent: false,
    txHash: null,
    header: null,
    response: null,
  };

  if (!send) {
    log("dry run: nothing signed, nothing sent. Set SEND=1 to sign.");
    return result;
  }

  if (!payer) throw new Error("SEND=1 but no payer wallet was provided");
  const signature = await payer.signTypedData(typed);
  log(`signed by ${payerAddress}: ${signature.slice(0, 20)}…`);

  // sanity: the signature must recover to the payer before we spend gas on it
  const { recoverTypedDataAddress } = await import("viem");
  const recovered = await recoverTypedDataAddress({ ...typed, signature });
  if (getAddress(recovered) !== payerAddress) throw new Error(`signature recovers to ${recovered}, not ${payerAddress}`);

  result.signature = signature;
  result.authorization = { ...message, signature };

  if (!broadcast) {
    log("signed, not broadcast. Set BROADCAST=1 to relay the transaction.");
    return result;
  }
  if (!relayer) throw new Error("BROADCAST=1 but no relayer wallet was provided");

  const client = publicClient(rpc);
  const wallet = createWalletClient({ account: relayer, chain, transport: http(rpc ?? ROBINHOOD_CHAIN.rpcUrls[0]) });

  // pre-flight: the nonce must be unused, and the value must be covered by the payer's balance
  const used = await client.readContract({
    address: USDG.address,
    abi: USDG_ABI,
    functionName: "authorizationState",
    args: [payerAddress, message.nonce],
  });
  if (used) throw new Error("this nonce was already used on chain; ask Stoa for a fresh request");
  const balance = await client.readContract({
    address: USDG.address,
    abi: USDG_ABI,
    functionName: "balanceOf",
    args: [payerAddress],
  });
  if (balance < BigInt(message.value)) throw new Error(`payer balance ${fromUnits(balance)} < ${fromUnits(message.value)} USDG`);

  const hash = await wallet.writeContract({
    address: USDG.address,
    abi: USDG_ABI,
    functionName: "transferWithAuthorization",
    args: [
      message.from,
      message.to,
      BigInt(message.value),
      BigInt(message.validAfter),
      BigInt(message.validBefore),
      message.nonce,
      signature,
    ],
  });
  log(`relayed: ${hash}`);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`transaction reverted: ${hash}`);
  result.sent = true;
  result.txHash = hash;
  result.receipt = { blockNumber: receipt.blockNumber, status: receipt.status, gasUsed: receipt.gasUsed };

  // 6. call the service again, with what we paid.
  // Indexers lag: the seller may verify before it can see the AuthorizationUsed event, and answer 402 once more.
  const header = buildStoaPayHeader({
    requirement,
    serviceId,
    paymentId: pay.body.paymentId ?? pay.body.payment?.id ?? serviceId,
    blockNumber: receipt.blockNumber,
    payer: payerAddress,
  });
  result.header = header;
  let second = await callService({ endpoint: target, payHeader: header, fetchImpl });
  const attempts = [second];
  for (let i = 0; i < 3 && second.status === 402; i++) {
    const waitMs = 2000 * (i + 1);
    log(`paid call returned 402 (the seller may not see the payment yet); retrying in ${waitMs}ms`);
    await new Promise((r) => setTimeout(r, waitMs));
    second = await callService({ endpoint: target, payHeader: header, fetchImpl });
    attempts.push(second);
  }
  result.response = second;
  result.attempts = attempts.map((a) => ({ status: a.status }));
  log(`paid call: HTTP ${second.status}`);
  if (second.status !== 200) {
    log("the paid call did not return 200. The payment is still on chain; report it with the tx hash.");
  }
  return result;
}

/** Ephemeral wallets for tests / dry runs. Never persisted. */
export function ephemeralWallet() {
  const key = generatePrivateKey();
  return privateKeyToAccount(key);
}

export { PaymentRequirementError, toUnits, fromUnits, keccak256, toHex };
