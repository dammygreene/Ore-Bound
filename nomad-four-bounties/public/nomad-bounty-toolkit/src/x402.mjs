// Parse the x402 payment requirement out of a Stoa service's HTTP 402 answer, and build the
// X-Stoa-Pay header from what was actually paid.
//
// Stoa's 402 carries an `x402` block:
//   { payTo, maxAmountRequired, asset, network, nonce, sign: { domain, message }, header }
// as documented at https://stoadex.com/docs/agent-services.

import { USDG, USDG_DOMAIN_TYPES, TRANSFER_WITH_AUTHORIZATION_TYPES } from "./config.mjs";

const HEX32 = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export class PaymentRequirementError extends Error {}

function need(cond, msg) {
  if (!cond) throw new PaymentRequirementError(msg);
}

/**
 * Parse and validate a Stoa 402 body.
 * Returns a normalised requirement with everything checked before a single signature is made.
 */
export function parseRequirement(body, { expectedChainId = 4663, expectedAsset = USDG.address } = {}) {
  need(body && typeof body === "object", "402 body is not an object");
  const raw = body.x402 ?? body.accepts?.[0]?.x402 ?? null;
  need(raw && typeof raw === "object", "402 body has no x402 payment block");

  const payTo = raw.payTo ?? raw.payToAddress;
  const asset = raw.asset ?? raw.token;
  const network = raw.network ?? body.network;
  const amount = raw.maxAmountRequired ?? raw.amountRequired ?? raw.amount;
  const nonce = raw.nonce;

  need(typeof payTo === "string" && ADDRESS.test(payTo), `payTo is not a 20-byte address: ${payTo}`);
  need(typeof asset === "string" && ADDRESS.test(asset), `asset is not a 20-byte address: ${asset}`);
  need(asset.toLowerCase() === expectedAsset.toLowerCase(), `asset ${asset} is not USDG ${expectedAsset}`);
  need(
    network === `eip155:${expectedChainId}` || Number(network) === expectedChainId,
    `network ${network} is not eip155:${expectedChainId}`,
  );
  need(typeof nonce === "string" && HEX32.test(nonce), `nonce is not bytes32: ${nonce}`);
  need(/^\d+$/.test(String(amount)), `amount is not an integer in USDG base units: ${amount}`);
  need(BigInt(amount) > 0n, "amount must be positive");

  const sign = raw.sign ?? null;
  const domain = sign?.domain ?? {
    name: USDG.eip712.name,
    version: USDG.eip712.version,
    chainId: expectedChainId,
    verifyingContract: expectedAsset,
  };
  const message = sign?.message ?? {
    from: null, // filled by the caller from its own wallet
    to: payTo,
    value: String(amount),
    validAfter: "0",
    validBefore: null,
    nonce,
  };

  need(String(domain.chainId) === String(expectedChainId), `domain chainId ${domain.chainId} != ${expectedChainId}`);
  need(
    String(domain.verifyingContract).toLowerCase() === expectedAsset.toLowerCase(),
    `domain verifyingContract ${domain.verifyingContract} is not USDG`,
  );
  need(domain.name === USDG.eip712.name, `domain name ${domain.name} is not "${USDG.eip712.name}"`);
  need(String(domain.version) === USDG.eip712.version, `domain version ${domain.version} is not "1"`);

  return {
    payTo,
    asset,
    network: `eip155:${expectedChainId}`,
    chainId: expectedChainId,
    amount: BigInt(amount),
    nonce,
    domain: {
      name: domain.name,
      version: String(domain.version),
      chainId: expectedChainId,
      verifyingContract: asset,
    },
    message: {
      from: message.from ?? null,
      to: message.to ?? payTo,
      value: String(message.value ?? amount),
      validAfter: String(message.validAfter ?? "0"),
      validBefore: message.validBefore != null ? String(message.validBefore) : null,
      nonce: message.nonce ?? nonce,
    },
    headerTemplate: normaliseHeaderTemplate(raw.header ?? body.header),
    raw,
  };
}

/**
 * Stoa returns `x402.header` in two shapes:
 *   - a string:            "stoa3009:<service id>:<payment id>:<block>:<payer address>"
 *   - an object:           { "X-Stoa-Pay": "stoa3009:ed1bd215:77b15de225c6a5be:131246156:" }
 * The object form was observed on the live /call endpoint. Take the template out of either, so a
 * seller's own header format is always honoured instead of falling back to our hardcoded guess.
 */
function normaliseHeaderTemplate(header) {
  if (typeof header === "string") return header;
  if (header && typeof header === "object") {
    const v = header["X-Stoa-Pay"] ?? header["x-stoa-pay"] ?? Object.values(header)[0];
    if (typeof v === "string") return v;
  }
  return null;
}

/**
 * Build the X-Stoa-Pay header value for a gasless (3009) payment.
 * Template from the docs: `stoa3009:<service id>:<payment id>:<block>:<payer address>`
 * substituted into whatever `x402.header` the service gave us.
 */
export function buildStoaPayHeader({ requirement, serviceId, paymentId, blockNumber, payer }) {
  const raw = { service: serviceId, serviceId, payment: paymentId, paymentId, block: blockNumber, payer };
  // Templates spell the same field several ways ("<payer address>", "{payer}", "<block>").
  const parts = {};
  for (const [k, v] of Object.entries(raw)) parts[norm(k)] = String(v);
  const template = requirement?.headerTemplate;
  if (typeof template === "string" && template.includes("stoa3009:")) {
    // Two template styles exist:
    //   a) placeholders to fill:  "stoa3009:<service id>:...:<payer address>"
    //   b) already-expanded with the payer left blank, as the live endpoint sends:
    //      "stoa3009:ed1bd215:77b15de225c6a5be:131246156:"   <- trailing colon, no payer
    // (b) must still end up carrying the payer, so append it when the field is present but empty.
    const hasPlaceholders = /\{(\w+)\}|<([^>]+)>/.test(template);
    if (!hasPlaceholders && template.endsWith(":") && payer) {
      return `${template}${payer}`;
    }
    return template.replace(/\{(\w+)\}|<([^>]+)>/g, (m, a, b) => {
      const key = (a ?? b).trim();
      const val = parts[norm(key)] ?? parts[norm(key.split(/\s+/)[0])];
      if (val == null) throw new PaymentRequirementError(`header template names unknown field ${key}`);
      return val;
    });
  }
  return `stoa3009:${serviceId}:${paymentId}:${blockNumber}:${payer}`;
}

/** "payer address" / "payer_address" / "PAYER" all normalise to "payeraddress". */
function norm(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The EIP-712 payload, ready for a wallet's signTypedData. */
export function typedDataFor({ domain, message }) {
  return {
    domain,
    types: { ...USDG_DOMAIN_TYPES, ...TRANSFER_WITH_AUTHORIZATION_TYPES },
    primaryType: "TransferWithAuthorization",
    message,
  };
}

/** Validate the time window rule from the docs: validAfter 0, validBefore at most 1 hour ahead. */
export function checkWindow({ validAfter, validBefore, nowSeconds }) {
  const after = BigInt(validAfter);
  const before = BigInt(validBefore);
  const now = BigInt(nowSeconds);
  need(after <= now, `validAfter ${after} is in the future`);
  need(before > now, `validBefore ${before} has already passed`);
  need(before - now <= 3600n, `validBefore is more than one hour ahead (${before - now}s)`);
  return true;
}
