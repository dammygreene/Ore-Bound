# Stoa runbook — pay an agent service gaslessly with USDG

The code is finished and tested (13/13). What is missing is a network path and a funded payer. This is the exact
sequence, in the order that keeps the money safe.

---

## 0. What is built

`public/nomad-bounty-toolkit/` — a push-ready public repo:

| file | role |
|---|---|
| `src/config.mjs` | chain 4663, USDG `0x5fc5…d168`, 6 decimals, domain `Global Dollar`/`1` |
| `src/x402.mjs` | parse the 402 `x402` block, validate it, build typed data and the `X-Stoa-Pay` header |
| `src/stoa.mjs` | discover → 402 → parse → sign → relay → paid call |
| `scripts/pay-stoa-service.mjs` | the CLI, dry run by default |
| `scripts/verify-usdg.mjs` | pre-flight against the live contract's `DOMAIN_SEPARATOR()` |
| `test/` | 13 tests, all offline |

## 1. Publish the repo (needs repo-create permission — the build agent's GitHub app lacks it)

```sh
cd public/nomad-bounty-toolkit
git init && git add -A
git -c user.email=you@example.com -c user.name="you" commit -m "Stoa gasless USDG payment agent (EIP-3009 / x402)"
gh repo create nomad-bounty-toolkit --public --source=. --remote=origin --push
```

## 2. Re-verify the constants on the live chain (do not skip)

```sh
cd public/nomad-bounty-toolkit && npm install
node scripts/verify-usdg.mjs
```

Expected: `OK` on chain id, symbol, decimals, name and **domain separator**. If any line says `FAIL`, stop — the
documented domain is wrong and nothing may be signed.

## 3. Pick the cheapest real service

```sh
node scripts/pay-stoa-service.mjs --list
```

Choose the lowest-priced service that actually answers. **Approval packet for the owner:**

| field | value |
|---|---|
| service | `<id / name>` |
| payTo | `<seller wallet from the 402>` |
| amount | `<price> USDG` (6 decimals) |
| chain | Robinhood Chain, 4663 |
| payer | `<fresh wallet, funded with exactly the price in USDG and 0 ETH>` |
| relayer | `<fresh wallet with a little ETH for gas>` |
| expected gas | one ERC-20 `transferWithAuthorization` call |
| reversible? | **no** — on-chain payments cannot be reversed |

Do not run the next step until the owner approves that exact table.

## 4. Dry run, then sign, then broadcast

```sh
# prints the typed data; signs nothing
node scripts/pay-stoa-service.mjs --service <id>

# signs only; the signature is recovered and checked against the payer before anything else
SEND=1 PAYER_PRIVATE_KEY=0x… node scripts/pay-stoa-service.mjs --service <id>

# signs and relays; the payer needs no ETH at all
SEND=1 BROADCAST=1 PAYER_PRIVATE_KEY=0x… RELAYER_PRIVATE_KEY=0x… \
  node scripts/pay-stoa-service.mjs --service <id>
```

Keys are read from the environment only. They are never written to disk, never echoed, and never stored in a
receipt.

## 5. What to hand in

| required | where |
|---|---|
| public repo with README | step 1 |
| **tx hash of the real USDG payment** on Robinhood Chain | step 4 (`receipts/stoa-<id>-<ts>.json` → `txHash`) |
| short note or screen recording of the service result | step 4 (the paid call's HTTP status and body are printed and saved) |

Link the tx as `https://robinhoodchain.blockscout.com/tx/<hash>`.

## 6. If a step fails

The bounty explicitly counts **valid failure reports**: "If any step of the payment flow fails, report it with the
error and tx hash". So capture, do not retry blindly:

- the HTTP status and body of the 402 and of the `/call` request;
- the exact typed data that was signed;
- the revert reason if the relay reverted (`receipt.status !== "success"` is already treated as failure by the code);
- the tx hash if one was produced.

Never describe a failed payment as successful.
