# Stoa bounty — offline evidence (this session)

Date: 2026-12-06T06:17:16Z · branch: arena/5264eabb-ore-bound · host: Linux sandbox (no mainnet egress)

## Environment
```
$ node -v
v22.22.3
$ npm -v
10.9.8
$ uname -sr
Linux 6.1.158+
```

## Dependency install
```
$ npm install
up to date in 246ms
$ node -e "import('viem')..."
viem loads OK (package.json pins viem 2.57.2)
```

## Test suite (offline)
```
$ npm test
# tests 15 / # pass 15 / # fail 0 / # skipped 0
```
Note: the runbook says 13 tests; the suite now has 15. Both pass. The runbook text is stale, not the code.

## Network reachability (the blocker)
```
$ curl -sS -m 15 -o /dev/null -w '%{http_code}' https://stoadex.com/
000   # OpenSSL SSL_connect: SSL_ERROR_SYSCALL
$ curl -sS -m 15 -o /dev/null -w '%{http_code}' https://rpc.robinhood.com/
000   # OpenSSL SSL_connect: SSL_ERROR_SYSCALL
$ curl -sS -m 15 -o /dev/null -w '%{http_code}' https://robinhoodchain.blockscout.com/
000   # OpenSSL SSL_connect: SSL_ERROR_SYSCALL
```
DNS resolves (stoadex.com -> 216.198.79.1, rpc.robinhood.com -> 99.86.101.93); the TLS handshake is reset.
Control: github.com, registry.npmjs.org and pypi.org are reachable, so this is an allowlist, not an outage.

## USDG verification (BLOCKED — needs rpc.robinhood.com)
```
$ node scripts/verify-usdg.mjs
ContractFunctionExecutionError: HTTP request failed.
  function: name()  address: 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168
  cause: Error: Client network socket disconnected before secure TLS connection was established
         code: ECONNRESET  host: rpc.robinhood.com  port: 443
EXIT CODE: 1
```
Correct behaviour: the script refuses to continue, so no signature can be made against an unverified domain.
None of the five checks (chain id, symbol, decimals, name, DOMAIN_SEPARATOR) could be evaluated.

## Service discovery (BLOCKED — needs stoadex.com)
```
$ node scripts/pay-stoa-service.mjs --list
failed: request to stoadex.com failed: fetch failed (ECONNRESET)
EXIT CODE: 1
```
No services could be listed, so no service could be selected and no 402 could be requested.

## Wallet credentials
```
PAYER_PRIVATE_KEY    not set
RELAYER_PRIVATE_KEY  not set
PRIVATE_KEY          not set
MNEMONIC             not set
SEED_PHRASE          not set
0x+64hex anywhere in env: 0
.env files in toolkit: 0    key/keystore files: 0    receipts/: none
```
No wallet exists in this environment and no key was ever requested, generated for mainnet, or stored.

## Offline flow rehearsal (synthetic 402, throwaway in-memory key)
Purpose: prove the payment plumbing is correct where the network does not have to cooperate.
No real funds, no network, no persisted key. The keypair existed only in the process and is gone.
```
payer  : 0x42978450bE01129b2CD3cC605877f43A5D57B1fE   (throwaway, discarded)
relayer: 0x80805ed3C2A9b432b8bdB8622EE1a959E94f236a   (throwaway, discarded)
distinct wallets: true

DRY · first call: HTTP 402
DRY · requirement: 0.250000 USDG to 0x8f3a5c21d9e04b7a6c1f2e3d4b5a69788c7d6e5f on eip155:4663 nonce 0xcd…cd
DRY · dry run: nothing signed, nothing sent.

SIGN · signed by 0x4297…B1fE: 0x79d65efe…
SIGN · signed, not broadcast.
recovered : 0x42978450bE01129b2CD3cC605877f43A5D57B1fE
MATCHES PAYER: true
broadcast happened: false | txHash: null

X-Stoa-Pay: stoa3009:svc-demo:pay-9:123456:0x42978450bE01129b2CD3cC605877f43A5D57B1fE
```
What this does and does not prove: the parse/validate/sign/recover/header path is sound and the dry run
spends nothing. It is NOT a Stoa payment and must never be presented as one.

## Bounty requirement mapping (from thenomad.website, fetched this session)

| requirement | status | why |
|---|---|---|
| public repo with README, no secrets | PENDING | repo exists and is public (dammygreene/Ore-Bound); no dedicated toolkit repo yet |
| tx hash of a real USDG payment on chain 4663 | **BLOCKED** | needs egress to rpc.robinhood.com + stoadex.com and a funded payer |
| note/screen recording of the service result | **BLOCKED** | needs a paid service call, which needs the above |
| gasless USDG payment after the bounty opened | **BLOCKED** | no transaction could be created |

## Verdict
Non-financial preparation is complete and verified. The bounty itself is NOT complete and is not claimed to be.
The single blocking dependency is outbound HTTPS to Robinhood Chain and Stoa, plus a dedicated funded payer
and a relayer for gas. Both are outside what this sandbox permits.
