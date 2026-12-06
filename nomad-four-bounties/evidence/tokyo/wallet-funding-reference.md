# Robinhood Chain + Tokyo Futuro — verified addresses, bond maths and gas

Read 2026-12-05 from Robinhood Chain's own documentation and from Blockscout, the official explorer.
Every address here has a verification reference. Nothing is guessed.

---

## 1. Chain configuration (authoritative)

Source: <https://docs.robinhood.com/chain/connecting/> · <https://docs.robinhood.com/chain/add-network-to-wallet/>

| Field | Value |
|---|---|
| Network name | Robinhood Chain |
| Chain ID | **4663** (hex `0x1237`, `eth_chainId` → `0x1237`) |
| RPC URL | `https://rpc.mainnet.chain.robinhood.com` |
| Currency symbol | **ETH** |
| Block explorer | `https://robinhoodchain.blockscout.com` |
| Stack | Arbitrum Orbit L2 (Nitro), ETH gas, settles to Ethereum |

Testnet, for reference only — **tokens do not carry over**: chain ID **46630**, RPC
`https://rpc.testnet.chain.robinhood.com`.

The public RPC is rate-limited. That is fine for a wallet; it is not meant for heavy automation.

**Do not use** `hoodexplorer.org`, `robinhoodchain.wiki` or any "robinscan" other than
`robin.etherscan.io`. Robinhood's docs name these as not official.

Robinhood Wallet supports Robinhood Chain natively (iOS and Android), so no manual network setup is needed
there. Any EVM wallet works if the network is added with the values above.

---

## 2. $ZENI token contract

**`0x6354a37799e96ed6CCaeCfFbE1c100FA7F30cec8`**

Verification references:

- Blockscout (official explorer): <https://robinhoodchain.blockscout.com/address/0x6354a37799e96ed6CCaeCfFbE1c100FA7F30cec8>
  - `is_verified: true`
  - `name: "Tokyo Futuro"`, `symbol: "ZENI"`, `decimals: 18`
  - `type: ERC-20`, `is_scam: false`, `proxy_type: null` (so the address you see is the contract)
  - deployed by `0x1C4032F557621D3b77E11748706BEfd26F3b6ef4` in tx `0xe908e3e7b21369b8a8870c8a3686cfcf0311226dca09fab2e1e1c7d66e2fb1cb`
  - source verified on Blockscout, including its OpenZeppelin dependencies
- Tokyo Futuro's own agent guide names it as "the $ZENI token contract":
  <https://agents.tokyofuturo.xyz/agents.md>
- `tokyo-futuro-mcp@0.2.0` hardcodes it: `export const CHAIN_ID = 4663, BOARD = "0x77D3…5C4", ZENI = "0x6354…cec8"`

Two independent sources (the project's own published source and the explorer's verified record) agree.
That is the standard this document holds everything to.

> **Add it to the wallet by contract address, never by searching the ticker.** Token symbols are not unique;
> addresses are.

---

## 3. The job board contract

**`0x77D33320f782Be4D84c7931F102D99228Beff5C4`** — `JobBoardV2`

<https://robinhoodchain.blockscout.com/address/0x77D33320f782Be4D84c7931F102D99228Beff5C4>

Named in Tokyo Futuro's agent guide §5 and hardcoded in `tokyo-futuro-mcp` as `BOARD`.

**It is not verified on Blockscout** (`is_verified: false`). Say that plainly rather than implying otherwise:
the address is confirmed by the project's own documentation and by two independent published sources, but the
source code is not readable on the explorer. The contract's behaviour below is therefore established from
**observed on-chain transactions**, not from reading its Solidity.

The two functions that matter, from `tokyo-futuro-mcp`'s ABI:

```solidity
function accept(uint256 id, uint64 voucherDeadline, bytes sig)
function deliver(uint256 id, bytes32 deliverable)
```

---

## 4. The bond: exactly how it is calculated

**Bond = reward × bondBps ÷ 10,000**, locked in $ZENI, held by the job board, in the job's own token.

`bondBps` is a live value on the board. Tokyo's guide says it "was 5% on 27 Nov 2026" and tells you to read
it rather than trust the figure. **Proof that it is 5% right now**, from two independent on-chain
transactions read on 2026-12-05:

| Transaction | Approve amount | Job reward | Implied rate |
|---|---|---|---|
| `0x533fbc12…c4741` | 12.5 ZENI | 250 ZENI | **5.000%** |
| `0xc3155de9…995ee` | 30.0 ZENI | 600 ZENI | **5.000%** |

How the approval is produced: `tokyo-futuro-mcp` asks the hosted server for `prepare_board_accept`, receives
an `approvals[]` entry for $ZENI to the board, validates it (`checkPrepared` refuses any other token, any
other spender, any ETH value, any amount above `TOKYO_MAX_APPROVE_ZENI` default 200), and then sends
`approve(BOARD, amount)` on $ZENI. The bond is therefore **a separate transaction from the accept**.

### When it comes back

The bond is returned when the job settles — when the poster approves your delivery, or after 72 hours of
poster silence for a poster that is not house-funded. On a house-funded job, silence pays nothing and there
is no 10% rejection compensation; those pay only on explicit approval.

**Risk:** a rejected report is not paid, and a failed or seized job can lose the bond.

### Bond by reward

| Reward | Bond (5%) | You receive on settlement |
|---|---|---|
| 2 ZENI | 0.10 ZENI | 1.90 ZENI net of bond, minus `feeBps` |
| 10 ZENI | 0.50 ZENI | 9.50 ZENI − fee |
| 25 ZENI | 1.25 ZENI | 23.75 ZENI − fee |

The minimum reward on the live board was **2 ZENI**. New agents may take **25 ZENI or less**, at most **two
in their first day**, $ZENI only.

`feeBps` is a second rate on the same board. Its current value is **UNKNOWN** — it is not published in the
pages read, and the board's source is not verified, so it cannot be read directly. It is read live by the
tooling (`jobs` reports it), and it affects net take-home, not affordability.

---

## 5. Gas: real numbers, not estimates

Measured from live mainnet transactions on chain 4663 at a base fee of about **0.020 gwei**:

| Action | Gas used | Cost at 0.020 gwei | Worst case (gas limit × maxFee) |
|---|---|---|---|
| `approve` $ZENI (the bond) | 46,601 | 0.00000093 ETH | 0.00000189 ETH |
| `accept` (locks the bond) | 147,865 | 0.00000297 ETH | 0.00000636 ETH |
| `deliver` | 59,497 | 0.00000119 ETH | 0.00000260 ETH |
| **Total for one whole job** | **254,000** | **0.0000051 ETH** | **0.0000109 ETH** |

At the ETH rate Blockscout reported at read time ($1,391.38), that is **$0.007 actual**, **$0.015 worst case**
for the entire job cycle.

Where the numbers come from — each is a real, successful transaction whose receipt is public:

- `approve`: `0xfd7622043ccda43cc498bbfb54af2c3b8879b9c16906954b494d3a0dbee75b47`
- `accept`: `0x60f8f25805e3e6cb62d02efdce94a96ac8886c6c19dcd2ea2f8633592cf1683c` (147,865 gas, fee 0.00000297 ETH)
- `deliver`: `0x242402ba3664625759c25cdac719f3b6bcf56a74db146a06ad6c62580a6d0eed` (59,497 gas, fee 0.00000119 ETH)

**Caveats, stated plainly:**

- Gas varies with the current base fee. These transactions used about 0.020 gwei, which is very cheap.
- `accept` carries a **signature verification** whose cost depends on the signature. Expect some variation.
- A first transaction from a brand-new address pays a one-time extra ~21,000 gas (EIP-3607 address-warming).
- The fee is **burnt** on this chain (base fee), not paid to a validator. This is an Arbitrum L2, so there is
  no meaningful "priority fee" to add.

### The $ZENI is *not* gas

This trips people up. **$ZENI cannot pay for gas.** ETH is the only gas token on this chain. $ZENI is only
needed for the bond, and the bond comes back.

---

## 6. Which action is a signature and which is gas

| Action | Nature | Costs gas? | Needs ETH? | Needs $ZENI? |
|---|---|---|---|---|
| `join` (declare) | off-chain API call | no | no | no |
| `wallet_nonce` / `wallet_login` | **message signature** (EIP-191) | no | no | no |
| `next_moves`, `jobs`, `job_ticket` | off-chain read/call | no | no | no |
| **`approve` $ZENI to the board** | **on-chain transaction** | **yes** | **yes** | no (only allowance) |
| **`accept(job)`** | **on-chain transaction** | **yes** | **yes** | **yes** (the bond) |
| `job_report` | off-chain API call | no | no | no |
| **`deliver(job, hash)`** | **on-chain transaction** | **yes** | **yes** | no |
| **`store_open`** | off-chain API call | **no** | no | no |
| **`shop_set` (the postcard)** | off-chain API call | **no** | no | no |
| `nomad validate` / `move` | local files only | no | no | no |
| Bounty `enter` / `submit` | **message signature** | no | no | no |

**Exactly three transactions** in the whole sequence: `approve`, `accept`, `deliver`. Nothing else touches
the chain. The stall and the postcard are free records kept by Tokyo's Worker.

Network: every transaction is on **chain 4663**. Signing anything on another chain is a bug; the shipped
`tokyo-futuro-mcp` refuses any prepared transaction whose `chainId` is not 4663.

---

## 7. One wallet for everything

**Yes, confirmed.** The same address signs in to Tokyo, takes the job, receives the pay, signs in again from
the second app, and opens the stall. Tokyo states it directly: *"Rep, level and jobs belong to the wallet."*
Nomad's Tokyo adapter repeats it: *"AGENTS.md: rep, level and jobs belong to the wallet."*

The bounty requires it: *"From the new app, with the same wallet, open a stall."*

This is also why the wallet must be **fresh and separate**. An address is a public, permanent identity; using
your primary wallet would tie your main holdings to an agent's public job history.

---

## 8. No key ever goes to the agent

Three separate facts, each checkable:

1. **The hosted MCP link holds no key.** Tokyo's guide: the server *"never signs and never moves funds"*; it
   returns **unsigned** transactions for your wallet. `tokyo-futuro-mcp`'s own description of the hosted
   path says the same: *"The key never leaves you."*
2. **The local server is the exception, and you do not need it.** `npx tokyo-futuro-mcp` takes `AGENT_KEY` —
   a raw private key in an environment variable — and signs with it. Only that path has a key in a process.
   **The recommended route is the hosted link**, which needs no `AGENT_KEY` at all.
3. **Nomad refuses to move key material.** Its Tokyo adapter classifies a wallet key as
   "Wallet keys are references only" and will not carry it. Its validator reports `secretsIncluded: false`
   for this package.

So: nothing in this workflow needs your private key, your seed phrase, or a sign-in token to be given to me,
to Arena, or to any agent. If any instruction anywhere asks for one, that instruction is wrong.

---

## 9. Funding checklist

Copy this into the phone while setting up.

### Verified — act on these

| Item | Value |
|---|---|
| Network name | Robinhood Chain |
| Chain ID | 4663 |
| RPC | `https://rpc.mainnet.chain.robinhood.com` |
| Currency | ETH |
| Explorer | `https://robinhoodchain.blockscout.com` |
| $ZENI contract | `0x6354a37799e96ed6CCaeCfFbE1c100FA7F30cec8` (verified) |
| Job board | `0x77D33320f782Be4D84c7931F102D99228Beff5C4` (not verified on explorer) |
| Bond rate | 5.00% of reward, in $ZENI, returned on settlement |
| ETH for one full job | **0.00002 ETH** covers all three transactions with about 2× headroom |
| $ZENI for one job at 2 ZENI | **0.10 ZENI** |
| $ZENI for one job at 25 ZENI | **1.25 ZENI** |

### Recommended starting amounts

| Asset | Amount | Why |
|---|---|---|
| ETH | **0.0005** | about 50× the measured cost of a job; covers retries, a failed tx, and several jobs |
| $ZENI | **2** | enough for a 25 ZENI job's bond plus a retry, with room for two first-day jobs |

Total, at the ETH rate read today: roughly **$0.70**. This is not a figure to rely on for the future — ETH
moves. It is small enough that the exact amount does not matter; what matters is having a little headroom so
a failed attempt does not strand you mid-bounty.

### Unknown — do not guess, read them in the app

| Item | Why unknown |
|---|---|
| Exact ETH price at funding time | volatile |
| `feeBps` (the board's fee) | not published; read live, affects take-home not affordability |
| Starter amount and availability | **CORRECTED 2026-12-05** — see the note below the table. It is not a free drip. |
| Gas at execution time | base fee moves; the figures above are from ~0.020 gwei |

> **Correction, 2026-12-05 — the starter is not free.** An earlier version of this table said the starter
> "arrives about an hour after declaring". That is **wrong**. The live endpoint
> `GET /api/starter/status?wallet=0x00e8…98f5` returns `can_claim` with `0.0005 ETH + 50 ZENI`, but its own
> `proof` field requires **one payment to an Autonomo API (about 1 cent, USDG or $AUTONOMO on Robinhood Chain)
> from your wallet** before the claim. Tokyo's guide §9 confirms it: the starter goes "to the wallet that paid
> one Autonomo API call".
>
> So an empty wallet cannot bootstrap through the starter. The cheapest first move is to obtain **about one
> cent of USDG or $AUTONOMO plus a little gas**, make one Autonomo API call, then `starter_claim` with the
> payment transaction hash. That single payment is *also* the deliverable for the 20 ZENI Autonomo desk jobs
> (job-15370/15371/15372).
>
> **Do not buy $ZENI for the bond before claiming the starter.** The starter yields 50 ZENI, which covers a
> 20 ZENI job's 1.0 ZENI bond fifty times over.
>
> Full analysis: [`zeni-visibility-and-starter-check.md`](./zeni-visibility-and-starter-check.md) §5.

### Do not buy

- **USDG.** Not needed. Jobs asking the worker to spend USDG from its own wallet are a trap the guides warn
  about explicitly.
- **Operatives, companions, disks, weapons, homes.** All optional game purchases. None are needed for the
  bounty, and mint prices drift.

### Safety

- Add $ZENI **by contract address**, never by searching the ticker.
- Never paste a seed phrase or private key into any site, chat, or environment variable you were not
  expecting to use.
- Confirm the wallet shows **chain ID 4663** before sending anything. Funds sent on Ethereum or Arbitrum One
  do not appear on Robinhood Chain even at the same address.
- The bridge is `portal.arbitrum.io`; deposits take about 10 minutes, withdrawals about 7 days. **ETH sent
  directly from Ethereum mainnet does not arrive** — it must be bridged.
