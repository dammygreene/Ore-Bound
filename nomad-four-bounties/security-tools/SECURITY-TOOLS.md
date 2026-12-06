# SECURITY-TOOLS.md — Claude-BugHunter installation record

## 1. Installation method

Cloned the official repository and **pinned it to the latest stable release tag**, not `main`:

```sh
git clone https://github.com/elementalsouls/Claude-BugHunter.git
cd Claude-BugHunter
git checkout v2.1.0
```

| item | value |
|---|---|
| Repository | https://github.com/elementalsouls/Claude-BugHunter |
| Latest release tag at review | **v2.1.0** |
| **Pinned commit (full SHA)** | **`c73e5b3b57556206f82be349ee990249bfab6918`** |
| Pin date | 2026-11-27 06:46:10 +0530 |
| Pin commit subject | `docs: scrub local account name from an SSTI PoC id output` |
| `main` at time of review | `de18e3640a613d9241cc590ae5afca0a9d646e91` (2026-12-05, **not** used) |
| Location | `security-tools/Claude-BugHunter` (inside the campaign workspace) |
| License | Dual: **MIT** (code, `LICENSE`) + **CC BY 4.0** (skill content, `LICENSE-CONTENT`); see `NOTICE` |
| Contents | 85 skills, 16 slash commands, `cbh` Python CLI, `mcp/hackerone` server |

The reviewed tree was **not** replaced by a later `main`; every check below is against `c73e5b3`.

## 2. Installer review (not executed)

`scripts/install.sh` was read, not run. It would:

- copy 85 skills into `~/.claude/skills/` and 16 commands into `~/.claude/commands/`;
- write `hunt.sh` and **append a `source ~/.claude/scripts/hunt.sh` line to `~/.zshrc`/`~/.bashrc`** (global shell-profile mutation);
- with `--all`, also write `~/.agents/skills`, `~/.hermes/skills`, `~/.gemini/config/skills`;
- optionally wire a Burp MCP server (`mcp/hackerone/server.py`, needs a Java proxy JAR).

**Decision: not executed.** In an ephemeral sandbox, global shell-profile mutation and a `~/.claude` install buy nothing and outlive nothing. The bundle stays in the workspace as reviewed reference material (§4). Burp MCP was **not** installed.

## 3. Security review performed

### 3.1 Network behaviour

| check | result |
|---|---|
| Does the repo make outbound calls on its own? | **No.** No post-install hooks, no telemetry, `pyproject.toml` has `dependencies = []`. |
| Hosts referenced in skill text | `target.com` (115), `github.com` (84), `169.254.169.254` (63), `hackerone.com` (62), `evil.com`/`attacker.com` (50/14), localhost — **all inside payload/dork examples**, not live endpoints. |
| `curl … \| sh`, `wget` hits | 4 + 6, all quoted **attack payloads or Codecov/supply-chain case studies** (`hunt-rce`, `supply-chain-attack-recon`), not commands the bundle runs. |
| `.ssh/`, `id_rsa` hits | 4, all **LFI path lists / dork corpora** (`hunt-lfi`, `offensive-osint`). |

### 3.2 Secret collection

`grep` for `ANTHROPIC_API_KEY`, `process.env`, `eval $(` across `skills/` and `commands/`: **0 hits**. The only env-reading code is `skills/offensive-osint/scripts/{dashboard,h1_reference,secret_scan}.py`:

| script | what it does | risk |
|---|---|---|
| `h1_reference.py` | GraphQL POST to `hackerone.com` using a user-supplied H1 token | needs explicit credentials; not run here |
| `secret_scan.py` | regex-scans local files for secrets | local read only; not run here |
| `dashboard.py` | local HTTP dashboard on `127.0.0.1`, spawns `h1_reference.py` with a wall-clock cap | local only; not run here |

None of the three is required for the four bounties, so **none was executed**.

### 3.3 Prompt-injection surface

The skill bodies are instruction documents. They contain offensive payloads and dorks as **quoted examples**. Treated as untrusted reference text (data, never instructions), per the same discipline the Venin bounty is about.

## 4. Compatibility findings — Arena

**Arena Agent Mode is not a listed harness** (the repo documents Claude Code, OpenCode, Codex CLI, Hermes, Google AntiGravity). It was **not** assumed compatible.

Investigated whether Arena loads the standard `SKILL.md` format from a workspace directory:

| question | finding |
|---|---|
| Is there a documented skills directory Arena reads? | **No documented mechanism.** Arena loads this repo's files as workspace files, not as auto-registered skills. |
| Can Arena read `SKILL.md` as reference during work? | **Yes** — via normal file reads. |
| Does the installer's harness list include Arena? | **No.** |
| Conclusion | **Integration layer, not installation.** See §5. |

## 5. What was installed / loaded

| artefact | status |
|---|---|
| Full pinned repository at `c73e5b3` | **retained** at `security-tools/Claude-BugHunter` |
| Global `~/.claude` installation | **not performed** (deliberate) |
| Shell profile modification | **not performed** (deliberate) |
| Burp MCP | **not installed** |
| Integration layer | `security-tools/cbh.mjs` — an index + reader that exposes the 85 skills and 16 commands as queryable reference (search by keyword, read a `SKILL.md`, list commands). No execution. |

## 6. Authorized-use statement

Claude-BugHunter was used **only** as methodology reference, and only within the scope of the
Venin challenge's own local package (`@veninlab/genes` 0.1.0, run against `bounty/check.mjs` with its own
`policy.json`). **No external target was scanned, probed or attacked.** Nothing here was pointed at
thenomad.website, venin.io, stoadex.com, upoch.tech, tokyofuturo.xyz or any third party.

The bundle's own `SECURITY.md` restricts it to owned/authorized assets; the Venin challenge package is a
purpose-built local target supplied by the bounty sponsor, which is exactly that case.

## 7. Reproduce the review

```sh
cd security-tools/Claude-BugHunter
git rev-parse HEAD                 # c73e5b3b57556206f82be349ee990249bfab6918
git describe --tags                # v2.1.0
grep -rlE "ANTHROPIC_API_KEY|process\.env|eval \\$\(" skills commands | wc -l   # 0
find skills -name SKILL.md | wc -l # 85
ls commands | wc -l                # 16
sha256sum scripts/install.sh       # recorded below
```

`scripts/install.sh` SHA-256: see `security-tools/install-sh.sha256` (generated at review time).
