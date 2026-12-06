#!/usr/bin/env bash
# Run BEFORE every `git add` / commit. Exits non-zero if anything private would be staged.
#
# Why this exists: the campaign lives in a PUBLIC repo, so the Venin winning entry must never be
# committed. But its directory is deliberately NOT gitignored (ignored files are dropped from the
# workspace snapshot - that caused a data loss on 2026-12-06). So the protection has to be a check,
# not an ignore rule.
#
#   bash reports/check-safe-to-commit.sh          # inspect
#   bash reports/check-safe-to-commit.sh --hook    # install as .git/hooks/pre-commit
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"   # /home/user/Ore-Bound
FORBIDDEN='workspace-full\.zip|workspace-public\.zip|venin-private|venin-private-submission\.zip|EVIDENCE\.local'

if [ "${1:-}" = "--hook" ]; then
  HOOK="$ROOT/.git/hooks/pre-commit"
  mkdir -p "$(dirname "$HOOK")"
  cat > "$HOOK" <<'HOOKEOF'
#!/usr/bin/env bash
# Installed by nomad-four-bounties/reports/check-safe-to-commit.sh --hook
staged=$(git diff --cached --name-only | grep -E 'workspace-full\.zip|workspace-public\.zip|venin-private|venin-private-submission\.zip|EVIDENCE\.local' || true)
if [ -n "$staged" ]; then
  echo "BLOCKED: private Venin material staged for a PUBLIC repo:" >&2
  echo "$staged" >&2
  echo "Unstage it: git reset -- <path>" >&2
  exit 1
fi
HOOKEOF
  chmod +x "$HOOK"
  echo "pre-commit hook installed at $HOOK"
  exit 0
fi

cd "$ROOT"
stageable=$(git add -An . 2>/dev/null | sed "s/^add '//; s/'$//" | grep -E "$FORBIDDEN" || true)

if [ -n "$stageable" ]; then
  echo "STOP - these private paths would be staged into the PUBLIC repo:"
  echo "$stageable" | sed 's/^/  /'
  echo
  echo "Do not use 'git add -A' here. Add explicit public paths instead, e.g."
  echo "  git add nomad-four-bounties/STATUS.md nomad-four-bounties/reports/"
  exit 1
fi

echo "safe: nothing private is stageable."

# Also assert the private material is actually present (catches a repeat of the snapshot loss).
missing=0
for f in \
  "nomad-four-bounties/venin-private/entries/empty-recipient.json" \
  "nomad-four-bounties/venin-private/submission/submit-text.md" \
  "nomad-four-bounties/venin-private/submission/dm-to-veninlab.md"; do
  [ -f "$f" ] || { echo "MISSING private file: $f"; missing=1; }
done
[ "$missing" -eq 0 ] && echo "private material present."
exit "$missing"
