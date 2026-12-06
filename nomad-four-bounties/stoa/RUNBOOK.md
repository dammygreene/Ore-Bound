# Stoa runbook — pay an agent service gaslessly with USDG

**Goal:** buy one real Stoa agent service on Robinhood Chain, paying in USDG with an **EIP-3009 signature** so the
payer needs no ETH for gas, and get the service's actual paid result back.

The code is finished and tested (13/13 offline). What it needs from you: a machine with normal network access, a
funded payer wallet, and approval of one exact payment.

Legend: **[OWNER]** = your terminal · **[APPROVAL]** = irreversible spend · **[AGENT]** = the tool does it.

---

## 0. Prerequisites

| item | why | check |
|---|---|---|
| Node.js 22+ | the toolkit is ESM + viem 2.57.2 | `node -v` |
| HTTPS to `stoadex.com` and `rpc.robinhood.com` | discovery, the 402, the verify call, the broadcast | `curl -sI https://stoadex.com/api/v1/services \| head -1` → `HTTP/2 200` |
| **Payer** wallet with USDG on chain 4663 | it signs; it needs **0 ETH** | USDG balance ≥ the service price |
| **Relayer** wallet with a little ETH | it submits the transaction and pays gas | ~0.0002 ETH is plenty for one ERC-20 call |
| `gh` (optional) | to publish the public repo | `gh auth status` |

Both wallets must be **fresh and dedicated**. Never use a wallet that holds anything you would miss.

## 1. Publish the public repo (the bounty requires one)

**[OWNER]** Repo creation was not available to the build agent (`createRepository` denied), so this directory is a
complete git repo ready to push.

```sh
cd nomad-four-bounties/public/nomad-bounty-toolkit

# 1. secret sweep BEFORE the first commit
grep -rInE "0x[0-9a-fA-F]{64}" --exclude-dir=node_modules . | grep -vE "0x[0-9a-fA-F]{64}[^0-9a-fA-F]" || echo "no 32-byte hex strings"
grep -rInE "PRIVATE KEY|mnemonic|seed phrase|sk_live_|ghp_" --exclude-dir=node_modules . || echo "no secrets"

# 2. commit and push
git init && git add -A
git -c user.email=you@example.com -c user.name="you" commit -m "Stoa gasless USDG payment agent (EIP-3009 / x402)"
gh repo create nomad-bounty-toolkit --public --source=. --remote=origin --push
```

Expected: a public URL. Open it and confirm `README.md` renders and there is **no** `.env`, key file or receipt
with a signature in the tree.

## 2. Install and re-verify the constants

**[OWNER]**

```sh
cd nomad-four-bounties/public/nomad-bounty-toolkit
npm install
npm test                                    # expected: # tests 13 / # pass 13 / # fail 0
node scripts/verify-usdg.mjs                # expected: five OK lines, then "USDG constants verified against chain."
```

`verify-usdg.mjs` checks the **live contract** against the documented constants:

| check | expected |
|---|---|
| chain id | `4663` |
| symbol | `USDG` |
| decimals | `6` |
| name | `Global Dollar` |
| **domain separator** | the locally computed one equals `USDG.DOMAIN_SEPARATOR()` |

If **any** line says `FAIL`, stop. That means the documented EIP-712 domain does not match the deployed token, and
signing would produce an unusable authorization.

## 3. Discover and choose the cheapest service

**[OWNER]**

```sh
node scripts/pay-stoa-service.mjs --list
```

Expected: a list of `id / price in USDG / name / endpoint`. Choose a service that:

- [ ] answers its endpoint (a paid one returns **402**)
- [ ] has the **lowest** price that still gives a checkable result
- [ ] is not something you would be embarrassed to have paid for in a public write-up

Then run a **dry run** (signs nothing):

```sh
node scripts/pay-stoa-service.mjs --service <id>
```

Expected output shape:

```
mode: DRY RUN
payer: (none configured)
  · service: <name> · price <p> USDG · https://…
  · first call: HTTP 402
  · requirement: <p> USDG to 0x<seller> on eip155:4663 nonce 0x…
  · dry run: nothing signed, nothing sent. Set SEND=1 to sign.
```

If the first call returns **200**, the service is already free — pick another.
If it returns **404/500**, the service is broken; record it and pick another (a documented failure is still worth
reporting, but it does not satisfy the bounty).

## 4. Approval packet — fill this in and approve it

**[APPROVAL]** Do not run step 5 until this table is filled from the dry run's real output:

| field | value (from the dry run) |
|---|---|
| service id / name | |
| **payTo** (seller wallet) | `0x…` |
| **amount** | `… USDG` (6 decimals) |
| **asset** | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` (USDG) |
| **chain** | Robinhood Chain, 4663 |
| **nonce** | `0x…` |
| payer address | `0x…` (holds USDG, holds no ETH) |
| relayer address | `0x…` (holds ETH, pays gas) |
| expected gas | one ERC-20 `transferWithAuthorization`, ~50–80k gas |
| validBefore | ≤ 1 hour after signing |
| reversible? | **no** |

Sanity checks before approving:

- [ ] `payTo` matches the service's own listing / docs, not just the 402 body
- [ ] the amount is the listed price, not more
- [ ] the nonce is bytes32 and fresh
- [ ] you are on **mainnet 4663**, not a testnet

## 5. Sign, then broadcast

**[OWNER]** Keep keys in the environment only — never in a file, never in shell history you keep.

```sh
# sign only (no gas spent, nothing sent): proves the signature recovers to the payer
SEND=1 PAYER_PRIVATE_KEY=0x… node scripts/pay-stoa-service.mjs --service <id>

# sign and relay
SEND=1 BROADCAST=1 \
  PAYER_PRIVATE_KEY=0x… RELAYER_PRIVATE_KEY=0x… \
  node scripts/pay-stoa-service.mjs --service <id>
```

What the tool does, in order, and what you should see:

| step | check | expected |
|---|---|---|
| 1 | service listed | `service: …` |
| 2 | first call | `HTTP 402` |
| 3 | payment request | `requirement: … USDG to 0x… nonce 0x…` |
| 4 | signature recovery | `signed by 0x…: 0x…` — must equal the payer |
| 5 | nonce unused | no error |
| 6 | payer balance ≥ value | no error |
| 7 | relay | `relayed: 0x<txhash>` |
| 8 | receipt status | `success` (a non-success throws) |
| 9 | paid call | `paid call: HTTP 200` |

Use `--out <dir>` to change where the receipt is written (default `receipts/`).

### Exit codes

| code | meaning |
|---|---|
| `0` | completed (dry run, signed, or paid — read the mode line) |
| `1` | failed; the error text is the evidence. Set `DEBUG=1` for the stack |

## 6. Verify the payment on chain

**[OWNER]** For the tx hash printed (and stored in `receipts/stoa-<id>-<ts>.json` → `txHash`):

```
https://robinhoodchain.blockscout.com/tx/<hash>
```

Confirm, in the receipt's `Logs` / token transfers:

- [ ] `AuthorizationUsed(authorizer = payer, nonce = <the nonce you signed>)`
- [ ] `Transfer(from = payer, to = <payTo>, value = <amount>)`
- [ ] the transaction was sent by the **relayer**, not the payer
- [ ] the payer's ETH balance did **not** change (that is the gasless proof)
- [ ] status `Success`

## 7. Verify the service actually served the paid call

The receipt stores `responseStatus` and `responseBody`. Expected `responseStatus: 200` and a body that is the paid
result (not a 402 and not "payment not found").

Optional independent check (a seller returns this; use the seller's id):

```sh
curl -s "https://stoadex.com/api/v1/services/verify?service=<id>&pay=<X-Stoa-Pay value>&consume=0" | jq
# expected: { "paid": true, ... }
```

`consume=0` does not burn the payment. Never run `consume=1` before the real call — it spends the payment.

## 8. Evidence to hand in

| required | source |
|---|---|
| public repo with README | §1 |
| **tx hash of the real USDG payment** | receipt `txHash` → `https://robinhoodchain.blockscout.com/tx/…` |
| note or screen recording of the service result | receipt `responseStatus` + `responseBody`, or a screen capture |
| no secrets committed | §1 sweep, re-run after any commit |

## 9. Troubleshooting

| symptom | cause | fix |
|---|---|---|
| `failed: fetch failed` | no route to stoadex.com | check `curl -sI https://stoadex.com/api/v1/services` |
| `service <id> is not listed` | wrong id, or the seller's $STOA lock dropped and the listing is paused | re-run `--list` |
| `first call: HTTP 200` | the service is free | pick a paid one |
| `asset … is not USDG` | the seller is pricing in another token | this toolkit does only USDG; skip it |
| `network … is not eip155:4663` | a testnet or another chain | `--list` again; do not sign |
| `domain name … is not "Global Dollar"` | the 402 carries a stale domain | trust `verify-usdg.mjs`: if that passes, report the mismatch and skip |
| `nonce … was already used` | replay of an old request | request a **fresh** `/call` (nonces are one-shot) |
| `payer balance … < … USDG` | underfunded | top up exactly the price; do not over-fund |
| `transaction reverted` | expired window, or nonce used by a parallel run | re-run the whole flow; the nonce is new each time |
| `validBefore is more than one hour ahead` | clock skew or a long pause between steps | re-run; signing is fast |
| `paid call: HTTP 402` | the `X-Stoa-Pay` header did not match the payment | check the header in the receipt against the docs' template |
| `paid call: HTTP 409` | the payment was already consumed | one payment buys one call; get a new one |
| signature recovers wrong | the key changed mid-run | one payer per run |

## 10. If a step fails, keep the evidence

The bounty explicitly counts **valid failure reports**: "If any step of the payment flow fails, report it with the
error and tx hash." So capture, in this order:

1. the HTTP status + body of the 402 and of the `/call` request;
2. the exact typed data that was signed (it is in the receipt, no secret in it);
3. the revert reason if the relay reverted;
4. the tx hash, if one was produced.

Then send it back with the receipt. Never describe a failed payment as successful.
