# Stoa bounty — network reachability report (sandbox, 2026-12-05)

The build environment used for this submission allows outbound traffic only to github.com,
codeload.github.com, api.github.com, registry.npmjs.org, pypi.org and files.pythonhosted.org.
Every other host is dropped at TLS. This is a property of the sandbox, not of the code.

## Reproduce

```sh
curl -sS -m 8 -o /dev/null -w "%{http_code}\n" https://stoadex.com/
curl -sS -m 8 -o /dev/null -w "%{http_code}\n" https://rpc.robinhood.com/
```

Observed (this environment):

```
stoadex.com        -> 000  (OpenSSL SSL_connect: SSL_ERROR_SYSCALL)
rpc.robinhood.com  -> 000  (connection dropped)
github.com         -> 200  (control: reachable)
```

## What this blocks

| Step | Tool | Status here |
|---|---|---|
| `GET https://stoadex.com/api/v1/services` | `scripts/pay-stoa-service.mjs --list` | `failed: fetch failed` (TLS dropped) |
| `GET .../services/<id>/call` (402 + x402 block) | same | unreachable |
| `GET .../services/verify` | seller side | unreachable |
| `USDG.DOMAIN_SEPARATOR()` / `authorizationState` | `scripts/verify-usdg.mjs` | `HttpRequestError: failed to fetch` |
| `transferWithAuthorization` broadcast | relayer | impossible: no RPC |

## What still works, and was checked

- Unit tests (10) on the x402 parser, EIP-3009 typed data, one-hour window rule, header template, USDG units.
- Integration tests (3) against a local mock Stoa + mock paid service, including a real EIP-712
  signature recovered back to the payer.

```
$ node --test
# tests 13
# pass 13
# fail 0
```
