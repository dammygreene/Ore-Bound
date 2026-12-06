# Tokyo Futuro "Moving Day" — offline verification

Bounty: `moving-day-take-your-agent-to-tokyo-kkt3` · deadline 10 Dec 2026 · 40 USDG × 5
Commit under test: `2708578` (branch `arena/5264eabb-ore-bound`)
Run date: 2026-12-05

Everything below was executed. Where something could not be executed, it says so and says why.

---

## 1. What this document does and does not prove

**It proves:** the agent package is structurally valid Universal Agent Format, its hashes are correct,
its archive matches its source directory, the archive is reproducible from source, tampering is detected,
and a set of real security defects in the validator are fixed and covered by tests.

**It does not prove:** that the agent has joined Tokyo, taken a job, been paid, moved, or opened a stall.
None of those have happened. They are blocked by network access, not by missing work — see §8.

---

## 2. Package facts, verified independently

Checked with `python3` and plain `hashlib`, not with the project's own code, so a bug in the validator
cannot hide a bug in the package.

| Property | Value | Result |
|---|---|---|
| `schemaVersion` | `1.0` | PASS |
| `id` | `01M93WQE0HVMZ5H899Z1A224V1` | PASS — 26 chars, valid Crockford base32 ULID |
| ULID timestamp | `2026-12-05T20:01:02.993Z` | consistent with the bundle date |
| `name` | `Kestrel` | PASS |
| Declared file hashes | 6 of 6 match the files on disk | PASS |
| Archive entry count | 7 (manifest + 6 content files) | PASS |
| Manifest hashes inside the archive | 6 of 6 match the archived bytes | PASS |
| Manifest on disk vs manifest in archive | byte-identical | PASS |
| Archive integrity (`unzip -t`) | no errors | PASS |

Archive: `kestrel.nomad`, 3918 bytes,
sha256 `06bcaf1808bbafde8498d47074fde1d63d2c3c84a819d3ba7de08bda7ae97540`.

---

## 3. Reproducibility from a clean clone

The strongest form of this check is not "it builds on my machine", it is "a fresh clone from the public
remote rebuilds the same bytes". That is what was run:

```
git clone --depth 1 --branch arena/5264eabb-ore-bound \
  https://github.com/dammygreene/Ore-Bound.git /tmp/verify-clone
cd /tmp/verify-clone/nomad-four-bounties/tokyo

npm test                        -> 26 tests, 26 pass, 0 fail
node build-nomad.mjs --check    -> reproducible: rebuild is byte-identical (3918 bytes)
sha256sum kestrel.nomad         -> 06bcaf18...aae97540   (same as the repo copy)
```

The rebuild is deterministic because everything that normally varies is pinned: entries are sorted, the
DOS timestamp is the fixed 1980-01-01 zero value, the deflate level is fixed, there are no extra fields
and no archive comment.

**Before this work the archive was not reproducible at all.** It had been built by hand with real
timestamps scattered across entries (20:01:08 and 20:01:20), so no one could rebuild it and no one could
tell whether the file in the repo was the file that was tested.

An independent rebuild with Python's `zipfile` (a different implementation, in a different language)
produces the same 7 entries with byte-identical contents; only the container's `version made by` field
differs. Content equality is the property that matters.

---

## 4. Tamper detection

Performed on copies, so the shipped package was never modified.

| Tamper | Detected by | Output |
|---|---|---|
| Append a line to `MEMORY.md` | hash check | `hash mismatch: MEMORY.md` |
| Append a PEM private key to `SOUL.md` | hash check **and** secret scan | `hash mismatch: SOUL.md` + `possible secret in SOUL.md` |
| Edit `agent/SOUL.md`, leave the archive alone | archive drift check | `archive copy differs from agent/: SOUL.md` |
| Replace `nomad.json` with `{ this is not json` | parse guard | `nomad.json is not valid JSON: ...` (no crash) |
| Add an unlisted file with a key inside | manifest coverage | `file is not listed in nomad.json: skills/tokyo-jobs/EXTRA.md` |

---

## 5. Defects found and fixed

Each was reproduced before being fixed, and each fix has a test that fails without it.

### 5.1 The placeholder wallet passed validation

`agent/AGENTS.md` carried `0x0000...0000` with a note saying to replace it, and `--check-agent` printed
`agent package: OK`. The check confirmed *an address existed*, not that it was a usable wallet.

The zero address is a perfectly well-formed 20-byte address that nobody holds the key for. A package
carrying it cannot take a job or open a stall, so the package was not submittable while reporting itself
as valid.

**Fixed:** the wallet line must contain a 20-byte address that is not the zero address. The shipped
package still has the placeholder, so `--check-package` now exits **1**. That is the correct answer:
the package is not submittable yet.

### 5.2 A manifest path read files from outside the package

A `nomad.json.files` key of `../../../../etc/hostname` made the validator open, read and hash a file
outside the package directory. Worse: declaring that path with the *correct* hash of `/etc/hostname`
made the package validate. A package that can reference arbitrary host files is a package that can
describe a machine it does not own.

**Fixed:** manifest paths must be relative, must contain no `..`, no drive letter, no backslash and no
NUL, and must resolve inside the agent directory. Absolute paths are refused.

### 5.3 Malformed `nomad.json` crashed the validator

`JSON.parse` was unguarded, so a corrupt manifest produced an uncaught `SyntaxError` and a stack trace
instead of a list of problems. A validator that dies on bad input cannot be used to diagnose bad input.

**Fixed:** parse errors are reported as problems. The process exits 1 with a message, not a stack trace.

### 5.4 The secret scan covered four files, and nothing covered the rest

The scan ran over `nomad.json`, `AGENTS.md`, `SOUL.md` and `MEMORY.md`. `memory/` and `skills/` were
never scanned. A session token sitting in `memory/2026-12-05.md` — correctly hashed, so not "tampered" —
passed entirely, because the hash check only proves a file matches what the manifest says, not that its
contents are safe to ship.

Related: a file present in the package but absent from `nomad.json` was ignored. An unhashed file is an
unchecked file, so anything added after the manifest was written travelled inside the archive unscanned.

**Fixed:** every file in the package is scanned, and any file not listed in the manifest is refused.

The scanner also matches on *shape* rather than vocabulary — PEM headers, `sk_live_`, `ghp_`, JWTs,
Slack tokens, the `tks_` token format, and real 12/24-word mnemonics. The generic words "private key"
and "seed phrase" only escalate to a finding when the same line also carries something value-shaped.

That distinction matters: `skills/evidence-hygiene/SKILL.md` contains the sentence *"Never save: private
keys, seed phrases, sign-in tokens"*. A scanner that flags its own safety instruction is a scanner people
turn off. There is a test asserting this exact file is **not** flagged.

### 5.5 Nothing compared `kestrel.nomad` to `agent/`

`sequence.mjs` never opened the archive. Edit one file in `agent/` and the archive still contained the
old one, still passed every check, and would be what actually travelled — the `.nomad` file is the
artifact, the directory is just where it is authored.

**Fixed:** `--check-package` reads the archive, compares it to the directory byte for byte, and also
verifies the hashes declared inside the archive against the archived bytes. It reads the archive as
hostile input (see §6).

### 5.6 `package.json` pointed at a file that does not exist

`"main": "index.js"` — there is no `index.js`. `npm test` also needed a path argument.

**Fixed:** the scripts now match the real entry points (`test`, `check`, `build`, `verify-reproducible`,
`set-wallet`), and `main` is gone in favour of `bin` entries that exist.

---

## 6. The archive is untrusted input

A `.nomad` file arrives from somewhere else — a move between apps, a hand-off, a download. It is
attacker-controlled by construction, yet the old code assumed it was a friendly zip.

`zip.mjs` is a dependency-free reader, written because adding a zip library to verify a 4 KB package is
not worth the supply chain, and because the security properties had to be explicit rather than inherited:

- entry names are rejected if absolute, if they contain `..`, a backslash, a drive letter or a NUL
  (zip-slip, in both its POSIX and Windows spellings)
- declared uncompressed size is checked against the inflated length
- the compression ratio is capped, so a zip bomb cannot exhaust memory
- duplicate entry names are refused
- the central directory is bounds-checked against the file length, so truncation is an error, not a
  partial read

Tested against hand-built malicious archives (`../../etc/passwd`, `/etc/passwd`, `..\..\evil`, `C:/win`,
a non-zip, and a truncated zip): all refused. A valid archive with a harmless name still parses, so the
rule is not over-broad.

---

## 7. Test suite

7 tests before, **26 after**. Every added test corresponds to a reproduced defect or to a rule the
bounty actually scores. There are no tests for the sake of a count.

```
npm test
# tests 26
# pass 26
# fail 0
```

Run from a fresh clone (§3), not only from the working tree.

---

## 8. What is blocked, and by what

The bounty requires three things to have *happened on chain*: a paid job, a move, a stall. None has
happened, and none can be made to happen from this environment:

| Host | Result |
|---|---|
| `agents.tokyofuturo.xyz` | curl exit 35 — TLS handshake fails before any request is sent |
| `tokyofuturo-syndicates.gate-server.workers.dev` | curl exit 35 |
| `thenomad.website` | curl exit 35 |

`fetch_page` reaches these hosts but is GET-only, so it can read `SKILL.md` and the bounty page and
nothing else. The city's tooling is MCP over JSON-RPC POST; signing `wallet_login` needs a key this
environment does not have and must not have.

The `nomad` CLI is not installable here (`npx nomad` → `ENOVERSIONS`), so `nomad move --dry-run` cannot
run either.

Bypassing any of this — proxying, fabricating a receipt, claiming a move that did not happen — is
explicitly out of bounds. The package is prepared so that the remaining steps are mechanical for whoever
holds the wallet; see `RUNBOOK.md`.

---

## 9. Standing on the untouched work

Venin and Stoa files are unaffected. This commit touches `nomad-four-bounties/tokyo/` only. The Stoa
toolkit's 19 tests still pass and its published blob is unchanged.
