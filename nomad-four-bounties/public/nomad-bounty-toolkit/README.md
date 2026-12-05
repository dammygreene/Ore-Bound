# nomad-bounty-toolkit

An agent toolkit for the Nomad bounties on Robinhood Chain: **gasless USDG payments with EIP-3009**
(Stoa agent services, x402), a **Upoch Risk Check** demonstration harness, and a **Tokyo Futuro / Nomad**
migration kit.

The design rule everywhere: **the payer signs, a separate relayer pays gas, and nothing irreversible happens
without an explicit environment flag.**

```
src/config.mjs     chain + USDG constants, all sourced from official docs (docs/SOURCES.md)
src/x402.mjs       parse the x402 payment requirement out of a Stoa 402, build the X-Stoa-Pay header
src/stoa.mjs       discover -> 402 -> parse -> sign -> relay -> paid call
scripts/pay-stoa-service.mjs   the CLI
scripts/verify-usdg.mjs        pre-flight: refuse to sign if the USDG domain does not match the chain
test/                          13 tests, no network required
```

## Quick start

```sh
npm install
npm test                 # 13 tests, all offline
npm run list             # list the paid agent services Stoa publishes
node scripts/verify-usdg.mjs    # confirm USDG on chain matches the documented EIP-712 domain
```

## Paying a Stoa agent service, end to end

```sh
# 1. dry run: discover, ask, parse and print the exact typed data. Signs nothing.
node scripts/pay-stoa-service.mjs --service <service-id>

# 2. sign only, with the payer wallet (holds USDG on Robinhood Chain, needs no ETH)
SEND=1 PAYER_PRIVATE_KEY=0x… node scripts/pay-stoa-service.mjs --service <service-id>

# 3. sign AND broadcast, with a relayer wallet that holds a little ETH
SEND=1 BROADCAST=1 \
  PAYER_PRIVATE_KEY=0x… RELAYER_PRIVATE_KEY=0x… \
  node scripts/pay-stoa-service.mjs --service <service-id>
```

Every run writes a receipt to `receipts/`. Receipts contain the tx hash, the header, the service response and the
redacted signature — **never a private key**.

### What the flow does

1. `GET /api/v1/services` — discover.
2. Call the service endpoint once; a paid service answers **HTTP 402**.
3. `GET /api/v1/services/<id>/call` — a fresh payment request carrying the `x402` block.
4. Parse and **validate** it (`src/x402.mjs`): `payTo`, `asset` must be USDG, `network` must be `eip155:4663`,
   `nonce` must be bytes32, the EIP-712 domain must be `Global Dollar` / version `1` / chain `4663` / USDG.
5. Build `TransferWithAuthorization { from, to: payTo, value, validAfter: 0, validBefore: ≤1h, nonce }` and sign
   it with the payer. The signature is recovered and checked **before** any gas is spent.
6. Pre-flight on chain: the nonce must be unused and the payer's USDG balance must cover the value.
7. The relayer calls `USDG.transferWithAuthorization(...)`; the payer never needs ETH.
8. Call the service again with `X-Stoa-Pay: stoa3009:<service>:<payment>:<block>:<payer>`.

## Security properties

- **Dry run by default.** `SEND=1` to sign, `BROADCAST=1` to send. Two explicit steps.
- **No key ever in a file or a log.** Keys come from the environment; receipts are redacted; `.gitignore` covers
  `.env*`, `*.pem`, `*.key`.
- **Fails closed.** A wrong chain id, a token that is not USDG, a domain whose name/version/contract disagrees with
  the docs, a malformed nonce, an amount of zero, a `validBefore` more than an hour out, an already-used nonce, or
  an insufficient balance **all abort before signing or broadcasting**.
- **`verify-usdg.mjs`** compares the documented domain against the contract's own `DOMAIN_SEPARATOR()` and
  `name()`/`decimals()`/`chainId`, and exits non-zero on any mismatch.

## Publish this repo

Repository creation was not available to the build agent, so this directory is a complete git repo, ready to push:

```sh
cd nomad-bounty-toolkit
git init && git add -A
git -c user.email=you@example.com -c user.name="you" commit -m "Stoa gasless USDG payment agent (EIP-3009 / x402)"
gh repo create nomad-bounty-toolkit --public --source=. --remote=origin --push
```

Before pushing, run the secret sweep:

```sh
grep -rInE "0x[0-9a-fA-F]{64}|PRIVATE KEY|mnemonic|seed phrase|api[_-]?key" --exclude-dir=node_modules . | grep -v "0x[0-9a-f]\{64\}" || echo "clean"
```

## Results so far

| item | value |
|---|---|
| Offline tests | **13 / 13 passing** (`node --test`) |
| Live discovery (`npm run list`) | blocked in the build sandbox — see `docs/SOURCES.md` §network |
| Real mainnet payment tx | **none yet** — no funded payer, no RPC egress |

An honest report of each blocker, with the exact error, is in `docs/SOURCES.md`. No transaction hash is claimed
that was not observed.

## Nomad hand-in helper

`scripts/nomad-signing.mjs` (copy: `nomad-signing.mjs` at the repo root) prints the **exact** strings your wallet must
sign for a Nomad hand-in, and the request bodies to POST. It never signs and needs no key.

```sh
node nomad-signing.mjs --bounty venin --text my-submission.md
node nomad-signing.mjs --bounty upoch --text my-submission.md --txs 0x<blocked>,0x<rollback>
node nomad-signing.mjs --bounty tokyo --text my-submission.md --txs 0x<payment>
```

Bounty slugs: `venin`, `upoch`, `tokyo`, `stoa`. The two messages it builds are:

```
Nomad bounty <slug>: enter at <ms>
Nomad bounty <slug>: submit <keccak-256 of text>[ with <h1>,<h2>] at <ms>
```

Sign with `personal_sign` using the wallet linked to your Nomad account; signatures expire after 10 minutes, so
sign and POST immediately.

## License

MIT.
