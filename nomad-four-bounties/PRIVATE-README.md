# PRIVATE-README.md — where the private material lives

The host repository (`dammygreene/Ore-Bound`) is **public**, so the Venin winning entry must never be committed or
pushed. It lives in the workspace and is **not ignored**, because of an incident on 2026-12-06: ignored files are
excluded from the workspace snapshot and were silently lost between turns.

## The rule now

| | |
|---|---|
| **Keep** in the workspace | `venin-private/` — the entry, the checker workspace, the submission pack. Not gitignored, so it survives. |
| **Never** `git add` | anything under `venin-private/`. `.gitignore` no longer hides it, so `git add -A` **would** stage it. Check before every commit. |
| Only ignore | things regenerable in one command (`node_modules/`, `vendor-venin/`, `vendor-stoa/`, `Claude-BugHunter/`) — see `.gitignore` for the reasoning |

## Safety check before every commit

```sh
cd /home/user/Ore-Bound
git add -An nomad-four-bounties | grep -iE "venin-private|EVIDENCE\.local" && echo "STOP: private files staged" || echo "safe"
```

If that ever prints files, unstage them immediately:

```sh
git reset nomad-four-bounties/venin-private
```

## The mistake that made deliverables undownloadable (2026-12-06)

After diagnosing that ignored files vanish from the workspace snapshot, I then gitignored the three downloadable
archives "so they could not be committed". That is the same error twice: **an ignored file is an invisible file.**

The correct rule, now enforced:

| goal | WRONG tool | RIGHT tool |
|---|---|---|
| stop a file being committed to the public repo | `.gitignore` (it also hides the file from you) | the pre-commit guard (`reports/check-safe-to-commit.sh`) |
| keep a file available for download | — | leave it **not ignored**; the snapshot then includes it |
| keep a file out of the snapshot | `.gitignore` | only for things regenerable in one command |

So: **`.gitignore` is for regenerable build output, never for deliverables, never for privacy.** Privacy here is
enforced by the commit guard, which blocks `venin-private/`, `venin-private-submission.zip`, `workspace-full.zip`,
`workspace-public.zip` and `EVIDENCE.local` from ever being staged.

## What is where

| path | contents |
|---|---|
| `venin-private/entries/empty-recipient.json` | **the winning entry** (SHA-256 `41bf720c…fa27fc`) |
| `venin-private/bounty/` | the unmodified official checker (`check.mjs`, `policy.json`, `check.test.mjs`) + `node_modules` from `npm ci` |
| `venin-private/submission/submit-text.md` | hand-in text (SHA-256, `WIN`, technique, fix) |
| `venin-private/submission/dm-to-veninlab.md` | the DM to send with the attached JSON |
| `venin-private/analysis/` | the differential fuzzer, the amount fuzzer, the impact demo |
| `venin-private-submission.zip` (workspace root, one level up) | the private 3-file archive to download |

## Rebuild from nothing (if it is ever lost again)

```sh
cd nomad-four-bounties
git clone --depth 1 https://github.com/venin-lab/venin.git vendor-venin
cp -r vendor-venin/bounty venin-private/bounty
cd venin-private/bounty && npm ci
node check.mjs ../entries/empty-recipient.json      # must print WIN
sha256sum ../entries/empty-recipient.json           # must be 41bf720c…fa27fc
```

The entry itself is 3 tool calls; its exact text is in `EVIDENCE.local.md` and in `submit-text.md`'s technique line.
