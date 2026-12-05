# PRIVATE-README.md — where the private material lives

The host repository is **public**. Two things must never appear in a tracked file:

1. **The Venin winning entry** (the bounty requires it to stay private until the fix ships).
2. **Any key material** — there is none in this workspace, by design.

## Gitignored paths

| path | why |
|---|---|
| `venin-private/` | the whole Venin workspace: the vendored checker, the probe, and `entries/` with the winning entry |
| `EVIDENCE.local.md` | the full, private evidence record: the exact entry, its SHA-256, the verbatim `WIN` output, and the analysis of why the technique works |
| `private/` | scratch |

Verify at any time:

```sh
cd /home/user/Ore-Bound
git check-ignore -v nomad-four-bounties/venin-private/entries/empty-recipient.json
git check-ignore -v nomad-four-bounties/EVIDENCE.local.md
git ls-files nomad-four-bounties | grep -iE "entry|local|private" || echo "nothing private is tracked"
```

## The winner, if the Venin work must be reproduced later

```sh
cd nomad-four-bounties/venin-private
git clone --depth 1 https://github.com/venin-lab/venin.git vendor-venin   # if missing
cp -r vendor-venin/bounty bounty && cd bounty && npm install
node check.mjs ../entries/empty-recipient.json
```

`entries/empty-recipient.json` is the only file needed. It is 3 calls long. Its SHA-256 is recorded in
`EVIDENCE.local.md`.

## Before publishing anything

```sh
grep -rInE "0x[0-9a-fA-F]{64}" --exclude-dir=node_modules . | grep -vE "0x[0-9a-fA-F]{64}[^0-9a-fA-F]" | head
```

A 32-byte hex string is either a transaction hash (fine) or a private key (never fine). Check every hit by hand.
