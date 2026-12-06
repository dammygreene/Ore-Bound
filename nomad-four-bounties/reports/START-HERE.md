# START HERE — what is done, what you do next

Four bounties, deadline **10 Dec 2026**. This page is the map; `STATUS.md` is the honest ledger.

## The one-line summary

| bounty | agent's part | your part |
|---|---|---|
| **Venin** | **done — verified `WIN`** | hand in (X handle ready: @dammygreene) |
| **Upoch** | code + tests done | run `upoch/RUNBOOK.md` on a machine with RPC |
| **Tokyo** | Nomad package + plan done | run `tokyo/RUNBOOK.md`, then `nomad move` |
| **Stoa** | client + 15 tests done | push repo, run `stoa/RUNBOOK.md` with a funded payer |

## Do these in this order

### 1. Venin — hand in today (15 min, no money, no risk)

Files: `venin-private/submission/`

1. Open **`dm-to-veninlab.md`**, attach
   `venin-private/entries/empty-recipient.json`, and send it to **@veninlab** on X.
   *Send the file, do not paste it inline. Do not post it publicly.*
2. Sign and submit through Nomad:

   ```sh
   cd public/nomad-bounty-toolkit
   node scripts/nomad-signing.mjs --bounty venin --text ../../venin-private/submission/submit-text.md
   ```

   It prints two exact strings. Sign each with the wallet linked to your Nomad account (`personal_sign`), then POST
   the bodies it shows. Signatures expire in 10 minutes, so sign then POST immediately.
3. Paste into the hand-in: SHA-256 `41bf720c…fa27fc`, the line `WIN`, and `@dammygreene`.

### 2. Stoa — publish, then one small payment (~30 min + ~1 USDG)

1. Push the public repo — commands are in `public/nomad-bounty-toolkit/README.md` §"Publish this repo".
2. On a machine with normal network: `npm install && npm test && npm run preflight` (expect 15/15 then a clean
   preflight).
3. `stoa/RUNBOOK.md` §3–§5: pick the cheapest service, fill the **approval table**, then `SEND=1` / `BROADCAST=1`.

### 3. Upoch — the seatbelt demo (~45 min + 0.001 ETH)

`upoch/RUNBOOK.md`, in order: setup → handover → **rules** → `node demo.mjs` → verify hashes on the explorer.
Do not skip §4: with no rules, everything is refused and the demo proves nothing.

### 4. Tokyo — the longest one (1–3 h, depends on the job board)

`tokyo/RUNBOOK.md`: paid job **first**, then `nomad move`, then the stall. The three gate tables are the submission.

## How to send work back to me

Paste, in one message:

- the receipt JSON (all of them contain no keys),
- the transaction hashes you got,
- any error text **verbatim**, and the step number it happened at.

I will cross-check each against the bounty's requirement list, flag anything that would be rejected, and draft the
submission text.

## The rules I held to

- No fabricated hashes, receipts, test counts or evidence. Where a step could not run, the failure is recorded
  verbatim instead of being papered over.
- No wallet key ever created, stored, printed or transmitted by me. The Venin work needs none at all.
- Nothing is claimed as `VERIFIED` without a command output next to it.
