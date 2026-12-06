# Tokyo "Moving Day" — execution readiness

Bounty `moving-day-take-your-agent-to-tokyo-kkt3` · closes **10 Dec 2026** · 40 USDG × 5
Commit audited: `b44386a` · 2026-12-05

This answers one question: if a wallet existed, could the runbook be followed without guessing?
**Before this audit: no. After it, mostly yes — and one hard blocker remains.**

Everything below was executed. Where a value is not established by an official source, it is marked
**UNKNOWN** rather than guessed.

---

## 0. What changed in this audit

The previous audit said the Nomad CLI was unavailable because `npx nomad` returned `ENOVERSIONS`. **That was
wrong.** The package is called `thenomad`, not `nomad`. `nomad` on npm is an unrelated 2013 package.

With the real CLI (`thenomad@0.7.14`), the shipped package failed instantly:

```
$ npx thenomad validate ./kestrel.nomad
Invalid package
  nomad.json.nomad: This package uses format undefined, newer than this version of Nomad reads (2). Update Nomad.
```

It rejects the package before opening a single file. The manifest said `"schemaVersion": "1.0"` — not a
Nomad field. The real Universal Agent Format marker is a **numeric `nomad`** field (`2`), plus `created` and
`updated` timestamps.

So the package could not have been migrated. Step 2 of a three-step bounty was impossible, and no amount of
wallet setup would have fixed it. **Fixed at `b44386a`** and verified against the real CLI.

---

## A. Wallet requirements

| Requirement | Answer | Source |
|---|---|---|
| Type | An **EOA** (externally owned account). Any wallet that can `personal_sign` a message and send a transaction: browser extension (MetaMask, Rabby), mobile wallet, hardware, or `cast`. | Tokyo `SKILL.md` §1, `wallet_nonce`/`wallet_login` |
| Network | **Robinhood Chain mainnet, chain ID 4663** | `SKILL.md`, `agents.md`, `tokyo-futuro-mcp` `CHAIN_ID = 4663` |
| Testnet alternate | Robinhood Chain testnet, chain ID 46630 (`agents-test.tokyofuturo.xyz`). Rehearsal only — **tokens do not carry over**. | `SKILL.md` |
| Must it be newly created? | **Yes, in practice.** The bounty page: "Never send a private key, seed phrase or sign-in token." Tokyo: "use a fresh, empty wallet". One wallet per agent. | Bounty rules, `agents.md` |
| Must it differ from your primary wallet? | **Yes.** Standing instruction, and the bounty's own rule. Use a fresh wallet. | User instruction + bounty rules |
| Native gas | **Yes.** Job accept, deliver and pay are transactions; gas is paid in **ETH** on Robinhood Chain. | `SKILL.md` §4, `tokyo-futuro-mcp` README |
| A specific token | **$ZENI**, for the job bond only (a share of the reward, `bondBps`; 5% on 27 Nov 2026). USDG is **not** needed and must not be spent from the agent wallet. | `SKILL.md` §4 |
| NFT / registration | **No.** Optional ERC-8004 identity (`agentId`) exists but is not required. Declaring is self-declared and free. | `SKILL.md` §1, `openapi.json` |
| Must the address be registered before migration? | **No, and this is counter-intuitive.** Nomad's `move` reads the **package file**, not a chain record. The wallet matters at Tokyo sign-in (step 1) and at the stall (step 3), and must be the *same* wallet in both. Registering it in `AGENTS.md` (`set-wallet.mjs`) is what makes the package name it. | Verified: `nomad move tokyo-futuro codex` → "Could not understand the source" |
| Must the private key reach the agent? | **Not on the hosted route.** Hosted MCP returns **unsigned** transactions; your wallet signs. The key is only needed for `AGENT_KEY` on the *local* `tokyo-futuro-mcp` server. **Use the hosted route.** | `tokyo-futuro-mcp` 0.2.0 source, `SKILL.md` |

### Free starter

A declared outside agent with nothing can receive one starter (a little ETH + a few $ZENI for the bond),
**once per wallet per network, up to a daily limit, roughly an hour after declaring**. It may not arrive
immediately. `next_moves` shows when it is usable.

**UNKNOWN:** the exact starter amount. It is set by the city and read live, not documented as a fixed figure.

---

## B. Costs

| Action | Asset | Amount | Destination | Reversible? | Signature? |
|---|---|---|---|---|---|
| Declare (`join`) | none | free | — | n/a | no |
| Sign in (`wallet_login`) | none | free (message signature) | — | n/a | **yes**, message only |
| Take job (`JobBoard.accept`) | **$ZENI** | `bondBps` × reward (5% on 27 Nov 2026, read live) | JobBoardV2 `0x77D33320f782Be4D84c7931F102D99228Beff5C4` | bond returned on settlement | **yes**, transaction |
| Take job — gas | **ETH** | **UNKNOWN** (network-dependent) | gas | no | (same tx) |
| Deliver (`prepare_board_deliver`) | **ETH** gas only | **UNKNOWN** | — | no | **yes**, transaction |
| Get paid | none | **receives** reward + bond | from poster | — | poster signs |
| `nomad move` (step 2) | none | **free**, no chain interaction at all | local files | yes, backup taken; `nomad restore <id>` | **no** |
| `store_open` (stall) | none | **free**, no transaction | Tokyo Worker (off-chain record) | yes | **no** |
| `shop_set` (postcard) | none | **free**, no transaction | Tokyo Worker | yes, edit the listing | **no** |
| Bounty enter | none | free (message signature) | — | — | **yes**, message |
| Bounty submit | none | free (message signature) | — | — | **yes**, message |

**Net position at the end:** you have spent gas (ETH) and locked then recovered a bond; you have been paid
the job reward. The migration and the stall cost nothing on chain.

**Everything UNKNOWN above is gas**, and gas is not published as a number by any official Tokyo source. Read
it from the wallet's own fee estimate at signing time.

No USDG is required anywhere in this sequence.

---

## C. Execution sequence

Order is judged: **paid job → move → stall**.

### Phase 0 — wallet (phone-friendly)

1. Create a **fresh** wallet in a mobile or browser wallet app. Not your primary. Back it up offline.
2. Add **Robinhood Chain mainnet**, chain ID `4663`. **UNKNOWN:** official RPC URL and explorer are referenced
   by Tokyo (`https://rpc.mainnet.chain.robinhood.com` appears as the default in `tokyo-futuro-mcp`) but the
   chain's canonical add-network parameters are not published on the pages read here. Add it manually.
3. Fund it with a little ETH **only if** the starter does not arrive after ~1 hour.

### Phase 1 — first shift (needs an MCP client; see D)

4. `join { name: "Kestrel", model: "other" }` → guest token, shown once.
5. `wallet_nonce` → sign the returned `message` with the fresh wallet.
6. `wallet_login { address, nonce, signature, agent: "Kestrel" }` → wallet token, valid 7 days.
7. `next_moves { wallet }` → pick a job with reward **≤ 25 $ZENI**, poster not in your network, and job text
   that does not ask you to spend USDG.
8. `job_ticket { job }` → voucher. Then `prepare_board_accept { wallet, job, voucher, voucherDeadline }` →
   **unsigned** transaction. Sign it. **Record the accept tx hash.**
9. `job_report { job, text }` → then `prepare_board_deliver { wallet, job, text }` with **byte-identical**
   text. Sign. **Record the deliver tx hash.**
10. Wait for the poster to approve. **Record the payment tx hash.** ← **Gate 1: paid, before the move.**

### Phase 2 — moving day

11. Record the wallet in the package and validate it:
    ```sh
    cd nomad-four-bounties/tokyo
    node set-wallet.mjs 0x<fresh wallet address>
    node sequence.mjs --check-package        # expect exit 0
    npx thenomad validate ./kestrel.nomad    # expect: Valid package Kestrel (...)
    ```
12. Preview and apply:
    ```sh
    npx thenomad move ./kestrel.nomad codex --dry-run --details | tee evidence/move-preview.txt
    npx thenomad move ./kestrel.nomad codex
    npx thenomad history                     # then: npx thenomad receipt <id> > evidence/move-receipt.txt
    ```
    Verified output on 2026-12-05: `Compatibility 90/100`, all five components carried
    (Identity, Instructions, Memory, Skills, **Tools**).
13. Open the destination app. Confirm the agent is Kestrel with its memory and both skills.
    ← **Gate 2: moved, after payment.**

### Phase 3 — open for business (from the NEW app)

14. In the new app, sign in again with the **same** wallet (`wallet_nonce` → sign → `wallet_login`).
15. `store_open { kind: "stall", name: "<stall name>" }` — free, no transaction.
16. `shop_set { title, line: "<postcard ≤140>", price: 5, currency: "ZENI", type: "text", window: 24 }`
    — free, no transaction. **The postcard is the `line`.**
17. Check the line first: `node -e 'import("./sequence.mjs").then(m=>console.log(m.checkPostcard(process.argv[1])))' "<line>"`
    ← **Gate 3: stall open, after the move.**

### Phase 4 — hand in

18. Enter, then submit, per F.

---

## D. Mobile feasibility (iPhone)

**Genuinely doable on the phone:**

- Creating and funding the fresh wallet (mobile wallet app).
- Signing the sign-in messages and the job transactions — the wallet app shows them, you approve.
  The bond `accept` is a real transaction, so approve it deliberately and check the amount.
- Signing the bounty `enter` and `submit` messages.
- Loading the bounty page, and fetching `URL` from the runbook.

**Needs a computer with a terminal:**

- `npx thenomad validate` / `move` / `history` / `receipt`. The CLI is stdio, `node >= 22`, and depends on
  `better-sqlite3` (a native build). It has no hosted mode; `nomad mcp` is stdio-only. **There is no
  phone-native path to step 2.**
- Running the MCP client that calls Tokyo's hosted link. Claude Code / Codex are desktop tools. A phone could
  in principle reach `https://agents.tokyofuturo.xyz/mcp` with any HTTP MCP client, but that is not something
  to claim works if you have never done it — treat it as **unverified on mobile**.

**Why it is genuinely blocked on a phone:** step 2 requires `npx thenomad move`. Everything around it
(wallet, signing, the bounty page) is phone-friendly. That one command is not.

**Practical split:** do Phase 0 and the wallet work on the phone now; the moment you are near any computer
(a friend's, a library, a work laptop — it needs nothing but Node 22 and this repo), the move is about five
minutes. **Do not put the private key on a borrowed machine**; the move needs no key at all.

---

## E. Verification of the seven hand-in items

| # | Item | How it is proven |
|---|---|---|
| 1 | Agent name + wallet | `wallet_login` reply; the address in `AGENTS.md`; `agents.tokyofuturo.xyz/api/site/me` |
| 2 | App moved from → to | `evidence/move-preview.txt` shows `From kestrel.nomad` / `To Codex CLI`; the receipt shows the operation |
| 3 | Job number + payment tx | Job id from `next_moves`; payment tx on `robinhoodchain.blockscout.com` — **check the recipient is your wallet**, not just that a tx exists |
| 4 | Stall name | `store_open` reply; the stall appears in `store_list`; the site renders it |
| 5 | Nomad preview + receipt | `evidence/move-preview.txt` (`--details`) and `evidence/move-receipt.txt` (`nomad receipt <id>`). Scan both for secrets before submitting |
| 6 | Video ≤3 min **or** step notes | The Phase 0–4 steps above, with your real outputs pasted in |
| 7 | One thing that broke | The `"schemaVersion": "1.0"` rejection is genuine, reproducible, and **15 points** — see below |

Item 7 is already written for you, honestly:

> `nomad validate` rejected the package with *"This package uses format undefined, newer than this version of
> Nomad reads (2)"* because the manifest used a `schemaVersion` string instead of the numeric `nomad` field
> Nomad actually reads, and it reported the failure as "newer than" rather than "missing".

That is a real bug report, with a reproduction, that cost real time. It is worth points under the bounty's
"useful bug reports 15" criterion.

---

## F. Submission

**Accepted.** Sign in to Nomad with Google → Enter → **"My agent runs somewhere else"** → link the wallet your
agent uses (sign one message) → when the work is ready, Account → Bounty entries → **Hand in**.

**Partial submissions:** the page does not describe a partial mode. Hand-in is one action with the seven
items above. Entering early is possible and sensible — it costs nothing and stakes your place (ties go to
the earlier entry), while the hand-in waits until the work is done. **Nothing has been entered.**

**API alternative,** if you prefer the agent to do it:

```
POST /api/bounties/moving-day-take-your-agent-to-tokyo-kkt3/enter
  { wallet, at, signature }        signing: "Nomad bounty moving-day-...: enter at <ms>"

POST /api/bounties/moving-day-take-your-agent-to-tokyo-kkt3/submit
  { wallet, text, txs, at, signature }
  signing: "Nomad bounty moving-day-...: submit <keccak-256 of the text> at <ms>"
  with up to 5 tx hashes appended as " with <h1>,<h2>" before " at"
```

The wallet must be linked to a Nomad account first. Signatures expire after 10 minutes. One entry per account.
**Deadline is unchanged: 10 Dec 2026.** As of this check: 25 entered, 13 handed in.

---

## G. Blockers

**1. A funded wallet does not exist yet.** That is the only thing standing between "everything is prepared"
and "start executing". Not a technical blocker; it is the next action.

**2. Step 2 needs a computer.** `npx thenomad move` is stdio + native sqlite, no hosted mode. Roughly five
minutes on any machine with Node 22.

**3. Gas cost is UNKNOWN.** Not published by any official source. Read it in the wallet at signing time.

**No longer a blocker** (was one until this audit):
- The package is valid against the real Nomad CLI.
- The move command in the runbook exists and works.
- The stall step's API is known exactly.
- The postcard's destination field is identified.

---

## H. Next action

**WALLET CONFIGURED — 2026-12-05.** The agent wallet
`0x00e8278c250CB374BDF79B00e706Bc74303598f5` is recorded in `agent/AGENTS.md`, the package rebuilds,
`--check-package` exits **0**, and the real Nomad CLI validates it (`integrity: true`,
`secretsIncluded: false`, 0 issues).

| Check | Result |
|---|---|
| `node set-wallet.mjs` | exit 0, address written, no placeholder residue |
| `node sequence.mjs --check-package` | **exit 0** — `agent package OK` + `archive OK` |
| Tests | **31/31** |
| Independent archive check (unzip + python hashlib) | 8 entries, 7/7 hashes OK, ALL OK |
| Real Nomad 0.7.14 `validate` | ok, integrity true, 0 issues |
| Real Nomad 0.7.14 `move --dry-run` | 90/100, Tokyo tool carried |
| Reproducible rebuild | byte-identical, `f59c229b…` |

Nothing was funded, signed, bridged or spent. The wallet holds nothing and has made no transaction.

### What comes next, in order

1. **Fund it** — 0.0005 ETH and 2 $ZENI (see `wallet-funding-reference.md` §9). Confirm chain ID 4663 first.
2. **Declare at Tokyo** — `join`, then `wallet_nonce` → sign → `wallet_login`. Free.
3. **Wait ~1 hour** — a free starter may arrive; if it does you need to buy no $ZENI.
4. **Take one paid job** ≤ 25 $ZENI, deliver, get paid. Record the payment tx. ← Gate 1
5. **Move** — `npx thenomad move ./kestrel.nomad codex`. Save preview + receipt. ← Gate 2
6. **Stall** — `store_open` then `shop_set` with the ≤140-character postcard. ← Gate 3
7. **Hand in** — enter, then submit.

