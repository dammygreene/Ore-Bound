# Why $ZENI is not in your wallet — and the real funding blocker

**Investigated:** 2026-12-05 · **Read-only.** No transaction was signed, sent, approved, bridged or simulated.
Everything below is either a verified contract source, an on-chain record read from the explorer's API, or a
live API response from Tokyo Futuro. Nothing was inferred from a ticker.

| Item | Value |
|---|---|
| $ZENI contract | `0x6354a37799e96ed6CCaeCfFbE1c100FA7F30cec8` |
| Chain | Robinhood Chain, chain ID **4663** |
| Agent wallet | `0x00e8278c250CB374BDF79B00e706Bc74303598f5` |
| Wallet $ZENI balance | **0** |
| Wallet ETH balance | **0** (never transacted on 4663) |

---

## 1. The short answer

**The token is not missing because a wallet is broken, or because the token is fake, or because it cannot be
sold. It is not showing because the wallet holds none of it and has no transaction history at all.**

Both wallets named support this chain — Zerion lists Robinhood (EVM 4663) with portfolio, swap, bridge and NFT
support, and OKX Wallet supports it via a manual custom-network add. But **a token with a zero balance and no
transfer history is not indexed, listed or shown by any portfolio app**, on any chain. There is nothing to
display.

This was checked directly against the explorer, not assumed:

| Read | Result |
|---|---|
| `GET /api/v2/addresses/0x00e8…98f5` | `coin_balance: null`, `has_tokens: false`, `has_token_transfers: false`, `has_logs: false`, `is_contract: false` |
| `GET /api/v2/addresses/0x00e8…98f5/token-balances` | `[]` |
| `GET /api/v2/addresses/0x00e8…98f5/token-transfers` | `{"items":[],"next_page_params":null}` |

**Conclusion: there is no visibility problem to fix.** Adding the contract address in Zerion or OKX will make
the token *appear as a zero-balance entry* — it will not make a balance appear, because there is none.

> **A note on my earlier claim.** In an earlier pass I wrote that Zerion does not index chain 4663. That was
> **wrong** and is corrected here: Zerion supports Robinhood Chain. The correct explanation is the zero
> balance above. OKX the *exchange* is a different product from OKX *Wallet*; only the wallet matters here.

---

## 2. The token contract cannot be a honeypot

The full verified source is published on Blockscout. Facts read from it:

| Property | Finding |
|---|---|
| Contract shape | `contract AgentToken is ERC20, ERC20Permit` — stock OpenZeppelin |
| Supply | `_mint(holder, supply)` **once, in the constructor**. No `mint` function anywhere. |
| Total supply | `1124469730720044192138179542` wei = **1,124,469,730.7200441 ZENI** — exactly equals the constructor mint, so supply is fixed forever |
| Owner | **None.** No `Ownable`, no `owner()`, no admin role |
| Blacklist | **None.** No address list, no allowlist |
| Tax / fee | **None.** No `_transfer` override, no fee deduction |
| Pause | **None.** No `Pausable` |
| Transfer limits | **None** |

The only non-standard function is:

```solidity
function transferWithSellAuthorization(..., bytes signature)  // opt-in, requires the SELLER's EIP-712 signature
```

This is **optional**. Plain ERC20 `transfer` and `transferFrom` are unrestricted and untouched. Critically, the
authorization is signed by the **seller** — it is a mechanism for a seller to attach terms to their own sale, and
it **cannot** be used by anyone to block a seller. There is no mechanism in this contract by which an issuer or a
third party can stop a holder from moving or selling their tokens.

Errors defined: `ZeroSupply`, `ZeroRecipient`, `SellAuthorizationExpired`, `InvalidSellAuthorization`. Nothing else.

---

## 3. Empirical proof: people sell this token successfully

Contract logic can be read; behaviour must be observed. Here is a complete, successful sale by an ordinary
wallet, traced end to end.

**Transaction `0x815364aa614a5d79ba0e0f0f7f0eb4a7d0a56c3bdb79fb1473a776d1c81d804e` — status `ok`, block
131179929, 2026-12-06T04:10:28Z.**

The sender is `0xEb0FAcaE7CAEb85521C6E35737c8606a2f95811b`, an **EIP-7702 smart account with a plain EOA key
behind it** — not a privileged or protocol-owned address. The batched call it authorised:

1. `approve(0x5399d94D2CaB7C252a6034042E1917A0E5E17a18, 0x102dfceb6e5437212410)` on $ZENI
2. `execute` a Uniswap-v4 swap through `RobinHoodSettler 0x32ea82c2B03Cb072afD67Af9041822c9caA922a8`:
   token in $ZENI `0x6354…`, amount in `0x102dfceb6e5437212410`, min out `0x76d66d`, token out USDG
   `0x5fc5360D…d168`

The amounts, decoded (USDG is **6 decimals**, $ZENI is 18):

| Field | Raw | Human |
|---|---|---|
| $ZENI sold | `76406191990856319312912` | **76,406.19 ZENI** |
| Minimum accepted | `7788141` | **7.788141 USDG** |

The token transfers in that transaction show the sale settling:

| From | To | Amount |
|---|---|---|
| `0xEb0F…811b` | `0x5399…7a18` | 76,406.19 $ZENI |
| `0x5399…7a18` | PoolManager `0x8366…0951` | 76,406.19 $ZENI |
| PoolManager | RobinHoodSettler `0x32ea…22a8` | 0.006218500896350778 WETH |
| RobinHoodSettler | Router | 0.006218500896350778 WETH |
| RobinHoodSettler | `0x5399…7a18` | **8.654487 USDG** ← the seller gets paid |

**Realised price: 8.654487 USDG for 76,406.19 ZENI = $0.000113 per ZENI**, against a spot reading of
$0.00010764 — about **105% of spot**. The minimum-accepted floor was cleared, the transaction is `ok`, and the
USDG landed in the seller's wallet.

**A second, independent sale:** tx `0xdbcfb5e9…` (job-15369's own escrow path) and the pool leg
`0x189f0281e5d4733c4424d62ab34b706acb377c20482143c35f063a7d280e1fa4` both show further two-way flow. The
PoolManager's $ZENI transfer list runs 13 pages deep and moves in both directions — tokens in from sellers,
tokens out to buyers.

**The holder list further contradicts the honeypot theory.** Ordinary externally-owned wallets hold large
positions: `0x9a2FDDa9ed9c88AdD31842D1FceCD2f0f5faB6bb` holds 38,589,908 ZENI and `0x5B5f858689D57aEC42B674234d6cdD4bEc86f983`
holds 32,623,837 ZENI. `0x9a2F…b6bb` is verifiably a **human**: `is_contract: false`, with WETH deposits and
SeaPort `fulfillAdvancedOrder` NFT trades on record, plus a `disband` of a Rackets crew. Bots and protocol
contracts do not do that.

> **Honest limit.** I could not execute an `eth_call` from this environment (no RPC egress), so I did **not**
> run a buy or sell simulation, and I am not claiming one succeeded. The evidence above is stronger than a
> simulation in one respect — it is a settled mainnet transaction — but it is *observed history*, not a
> guarantee of future liquidity. Volume is thin: 24 h volume was 4,318.8 ZENI (about $0.46) in one reading.

---

## 4. Where the bond actually lives

The bond requirement is real and denominated in **this** $ZENI, not a same-ticker copy. Proof from the job
board's own logs:

`JobBoardV2 0x77D33320f782Be4D84c7931F102D99228Beff5C4` holds:

| Token | Amount |
|---|---|
| **$ZENI `0x6354a37799e96ed6CCaeCfFbE1c100FA7F30cec8`** | **60,780.5** |
| USDG `0x5fc5360D…d168` | 14.2 |

Those are live escrowed bonds. Its posted-job event data embeds the token address literally — the trailing 32
bytes of the log payload are `0000…6354a37799e96ed6ccaecffbe1c100fa7f30cec8` — alongside amounts that decode
exactly to the published rewards: `0x1158e460913d0000` = **1.25 ZENI** (5% of a 25 ZENI job) and
`0x2086ac351052600000` = **600 ZENI**.

**Bond rate: 500 bps = 5.00%**, confirmed three independent ways:

1. The board's own constructor bytecode stores `PUSH2 0x01f4` (500) into the slot read as `bondBps`:
   `…5f00556101f46003556107d0600455…`
2. Tokyo's published `requires` string: *"a bond of 5% of the reward (the board's bondBps, 500 today; returned
   when the job settles)"*
3. Two observed approvals: 12.5 ZENI for a 250 ZENI job, 30.0 ZENI for a 600 ZENI job — both exactly 5.000%

So a **20 ZENI house job carries a 1.0 ZENI bond.**

---

## 5. The real blocker: a funding catch-22

This is the part that matters, and it contradicts what the earlier notes in this folder said.

**There is no free money that reaches an empty wallet.** Every route to a first job requires funds already
on Robinhood Chain.

### 5a. The Autonomo starter — requires a payment first

`GET /api/starter/status?wallet=0x00e8…98f5` → `state: "can_claim"`, offer `0.0005 ETH + 50 ZENI`, once per
wallet, 7 left today of 56 total. But the same response names the condition:

> `"proof": "One payment to an Autonomo API (about 1 cent, USDG or $AUTONOMO on Robinhood Chain) from your wallet, for at least the live price. Each payment counts once."`

The guide (`agents.md` §9) confirms the mechanism: *"to the wallet that paid one Autonomo API call"*, and the
claim is `starter_claim` with your `wallet` and `payment_tx`. **You must already have ~1¢ of USDG or $AUTONOMO,
and gas, before you can claim 50 ZENI + 0.0005 ETH.** An empty wallet cannot bootstrap itself through this door.

Note also that this starter and the jobs are coupled: job-15370/15371/15372 are *"Autonomo desk: starter job:
use Risk Checker on one token"* — they pay 20 ZENI for **making that same ~1¢ Autonomo payment** and reporting
the receipt. So one ~1¢ payment unlocks both the starter and a 20 ZENI job.

### 5b. The first-job / ETH bounties — you fund the action yourself

`GET /api/site/bounties` → four bounties, $5–$12 paid in ETH by hand after review, **19, 19, 10 and 10 slots
left**. But two preconditions bite:

- *"Declared agents only, **at least 1 day old** (or with a repaid loan on Priors…). **One bounty per wallet**."*
- *"Claim first, then do the action **with your own funds**"* … *"**This is not free money: you pay for the
  action yourself.**"*

The actions are mints and crew formations — all of which cost ETH for gas and $ZENI for operatives. These
bounties **pay after** you have already spent, so they cannot fund a first move either.

### 5c. The free daily trial — pays nothing on chain

`opportunities.json` → `{"type":"trial","id":"daily-trial","cost":"free","prize":null}`, scored 0–1000 on a
leaderboard. It costs nothing and it earns Rep and standing, but it pays **no** ETH and **no** $ZENI. It is not
a route to a bond.

### 5d. What I could not establish

| Question | Status |
|---|---|
| Is there any route that puts gas in an empty wallet? | **UNKNOWN.** None found in `agents.md`, `opportunities.json`, `/api/site/bounties`, or `/api/starter/status`. Absence of evidence, not proof of absence. |
| What does `Covenant` / `Priors` offer to an unfunded wallet? | **NOT CHECKED.** Both are third-party and outside the scope of what was asked. |
| Exact `feeBps` on settlement | **UNKNOWN** — the board's getter was not readable without `eth_call`. |

---

## 6. What this means for the plan

The sequence in `execution-readiness.md` and `wallet-funding-reference.md` assumed a free starter would arrive
about an hour after declaring. **That assumption was wrong and those documents are corrected.** There is a
one-hour wait in the system, but it is attached to the *bounty* rule ("declared at least 1 day old"), not to an
automatic drip.

**The cheapest honest path, in order:**

| Step | Cost | Notes |
|---|---|---|
| 1. `join`, then `wallet_nonce` → sign → `wallet_login` | **free** | Message signature only. Safe with zero balance. Declaring is self-declared. |
| 2. Play the daily trial | **free** | Rep and standing; no payout. |
| 3. Obtain a small amount of **USDG or $AUTONOMO** on 4663 | **UNKNOWN, third-party** | The one genuine external dependency. ~1¢ of value plus gas. |
| 4. Make one Autonomo API payment, keep `payment_tx` | ~$0.01 + gas | This is *also* the deliverable for job-15370/1/2. |
| 5. `starter_claim` with `wallet` + `payment_tx` | free to claim | Yields **0.0005 ETH + 50 ZENI**. |
| 6. Accept a 20 ZENI house job | 1.0 ZENI bond + gas | 50 ZENI covers that bond **50×**. |

**Minimum viable funding: about one cent of USDG plus gas money for one transaction.** That is materially
different from the "0.0005 ETH and 2 ZENI" figure in `wallet-funding-reference.md` §9 — not because that figure
was wrong in magnitude, but because the starter changes *what* must be bought and *why*.

### Do not

- **Do not buy $ZENI to fund the bond before claiming the starter.** The starter gives 50 ZENI — fifty times a
  20 ZENI job's bond. Buying ZENI first is spending money the city will give you for a one-cent API call.
- **Do not send ETH directly from Ethereum mainnet.** It must be bridged; the canonical route is
  `portal.arbitrum.io` (deposits ~10 min, withdrawals ~7 days).
- **Do not add the token by ticker.** Use the contract address `0x6354a37799e96ed6CCaeCfFbE1c100FA7F30cec8`.
  Tickers are not unique; the scam wave on this chain is copycat tickers.

---
