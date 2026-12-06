// Network + token constants for the Nomad four-bounty campaign.
// Every value here is sourced from official documentation; see docs/SOURCES.md.
// Nothing here is guessed: addresses that were not confirmed in docs are marked UNVERIFIED and refused at runtime.

export const ROBINHOOD_CHAIN = Object.freeze({
  id: 4663,
  name: "Robinhood Chain",
  rpcUrls: ["https://rpc.robinhood.com"],
  explorer: "https://robinhoodchain.blockscout.com",
});

// USDG (Global Dollar) on Robinhood Chain, from the Stoa docs' own example:
// https://stoadex.com/docs/api -> "sell 0.01 ETH for USDG" uses buyToken=0x5fc5...
// Confirmed a second time in the Stoa agent-services example script's TOKENS table.
export const USDG = Object.freeze({
  address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
  symbol: "USDG",
  decimals: 6,
  // EIP-712 domain as documented at https://stoadex.com/docs/agent-services
  eip712: Object.freeze({
    name: "Global Dollar",
    version: "1",
  }),
});

// Upoch Guard contract on Robinhood Chain, from the @upoch/guard README:
// "Contract (Robinhood Chain, 4663): 0x6179d9123c3c1f9e82f948101a4350cb55aa8c27"
export const UPOCH_CONTRACT = "0x6179d9123c3c1f9e82f948101a4350cb55aa8c27";

/** USDG amount conversion: 6 decimals. */
export function toUnits(amount) {
  const [whole, frac = ""] = String(amount).split(".");
  if (!/^\d+$/.test(whole) || !/^\d{0,6}$/.test(frac)) throw new Error(`not a USDG amount: ${amount}`);
  return BigInt(whole) * 1_000_000n + BigInt((frac + "000000").slice(0, 6));
}

export function fromUnits(units) {
  const v = BigInt(units);
  return `${v / 1_000_000n}.${String(v % 1_000_000n).padStart(6, "0")}`;
}

/** The EIP-712 types for EIP-3009 TransferWithAuthorization, exactly as the standard defines them. */
export const TRANSFER_WITH_AUTHORIZATION_TYPES = Object.freeze({
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
});

/** USDG decimals for the EIP-712 domain. */
export const USDG_DOMAIN_TYPES = Object.freeze({
  EIP712Domain: [
    { name: "name", type: "string" },
    { name: "version", type: "string" },
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" },
  ],
});

/** The USDG ABI fragments this toolkit uses. Minimal on purpose: only what is called or read. */
export const USDG_ABI = Object.freeze([
  {
    type: "function",
    name: "transferWithAuthorization",
    stateMutability: "nonpayable",
    inputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" },
      { name: "nonce", type: "bytes32" },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "authorizationState",
    stateMutability: "view",
    inputs: [
      { name: "authorizer", type: "address" },
      { name: "nonce", type: "bytes32" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "DOMAIN_SEPARATOR",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "bytes32" }],
  },
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  {
    type: "event",
    name: "AuthorizationUsed",
    inputs: [
      { name: "authorizer", type: "address", indexed: true },
      { name: "nonce", type: "bytes32", indexed: true },
    ],
  },
  {
    type: "event",
    name: "Transfer",
    inputs: [
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "value", type: "uint256", indexed: false },
    ],
  },
]);
