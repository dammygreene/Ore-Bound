# Sources and verification log

Every constant and rule in this toolkit traces to one of these documents. Nothing is invented.

## Constants

| constant | value | source |
|---|---|---|
| Robinhood Chain id | `4663` | https://stoadex.com/docs/agent-services ("`network` `eip155:4663`"), https://stoadex.com/docs/api (`"chainId": 4663`) |
| USDG address | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | https://stoadex.com/docs/api (USDG buyToken in the quote example), confirmed again in the agent-payments script's token table |
| USDG decimals | `6` | https://stoadex.com/docs/agent-services ("USDG has 6 decimals"), https://stoadex.com/docs/api |
| EIP-712 domain | name `Global Dollar`, version `1` | https://stoadex.com/docs/agent-services |
| x402 block fields | `payTo`, `maxAmountRequired`, `asset`, `network`, `nonce`, `sign`, `header` | https://stoadex.com/docs/agent-services |
| Authorization window | `validAfter: 0`, `validBefore: ≤ 1 hour ahead` | https://stoadex.com/docs/agent-services |
| Header format | `X-Stoa-Pay: stoa3009:<service id>:<payment id>:<block>:<payer address>` | https://stoadex.com/docs/agent-services |
| Verify endpoint | `GET /api/v1/services/verify?service=<id>&pay=<link>&consume=1` | https://stoadex.com/docs/agent-services |
| Upoch contract | `0x6179d9123c3c1f9e82f948101a4350cb55aa8c27` (chain 4663) | `@upoch/guard` README, https://upoch.tech/docs/mcp |

The official example scripts linked from the Stoa docs
(`examples/agent-services/pay-gasless.mjs`, `buy-a-call.mjs` in `github.com/StoaDex/Stoa`) were **not** readable at
build time: the repository responded `Repository not found` to both `git clone` and the API. This implementation was
therefore written from the documented protocol, and validated by its own tests (15 passing), not copied.

## Network reachability of the build sandbox

```
$ curl -sS -m 8 -o /dev/null -w "%{http_code}\n" https://stoadex.com/
000            # OpenSSL SSL_connect: SSL_ERROR_SYSCALL  -> TLS dropped
$ curl -sS -m 8 -o /dev/null -w "%{http_code}\n" https://rpc.robinhood.com/
000            # connection dropped
$ curl -sS -m 8 -o /dev/null -w "%{http_code}\n" https://github.com/
200            # control
```

```
$ node scripts/pay-stoa-service.mjs --list
failed: fetch failed

$ node scripts/verify-usdg.mjs
HttpRequestError: failed to fetch
```

So: discovery, the 402 exchange, the verify call and the broadcast could **not** be exercised here. Everything that
does not need the network — parsing, validation, typed data, signature recovery, header construction, unit handling,
and the full flow against a local mock — is tested and passing.

## What is deliberately not done

- No transaction was signed for mainnet.
- No private key was ever written to disk, a log, or a receipt.
- No endpoint, address or amount was guessed to make a demo look complete.
