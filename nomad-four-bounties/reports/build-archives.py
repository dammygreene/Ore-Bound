#!/usr/bin/env python3
"""Build downloadable archives of the workspace.

Rules learned the hard way:
  * node_modules/ and vendored clones are REGENERABLE in one command -> exclude, with the
    command printed in MANIFEST.txt. They are 184 MB of the 197 MB here.
  * .git/ is metadata; the history lives on GitHub. Exclude, state the branch.
  * venin-private/ is PRIVATE. It ships in workspace-full.zip and in
    venin-private-submission.zip, never in workspace-public.zip.
"""
import hashlib
import os
import sys
import zipfile
from datetime import datetime, timezone

ROOT = "/home/user/Ore-Bound"
OUT = ROOT

EXCLUDE_DIRS = {".git", "node_modules", "dist", "coverage", ".next", "build", "target", "__pycache__"}
EXCLUDE_PATHS = {
    "nomad-four-bounties/vendor-venin",       # git clone, public repo, pinned commit
    "nomad-four-bounties/vendor-stoa",
    "nomad-four-bounties/security-tools/Claude-BugHunter",
}
# never archive an archive into itself
SELF = {"workspace-full.zip", "workspace-public.zip", "venin-private-submission.zip"}

PRIVATE_PREFIXES = ("nomad-four-bounties/venin-private/",)


def walk(include_private: bool):
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in EXCLUDE_DIRS)
        rel_base = os.path.relpath(base, ROOT).replace("\\", "/")
        if rel_base == ".":
            rel_base = ""
        dirs[:] = [d for d in dirs if f"{rel_base}/{d}".lstrip("/") not in EXCLUDE_PATHS]
        for name in sorted(files):
            rel = f"{rel_base}/{name}".lstrip("/")
            if rel in SELF or name in SELF:
                continue
            if not include_private and any(rel.startswith(p) for p in PRIVATE_PREFIXES):
                continue
            yield rel, os.path.join(base, name)


def sha256(path, limit=None):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        remaining = limit
        while True:
            chunk = fh.read(1 << 20 if remaining is None else min(1 << 20, remaining))
            if not chunk:
                break
            h.update(chunk)
            if remaining is not None:
                remaining -= len(chunk)
                if remaining <= 0:
                    break
    return h.hexdigest()


MANIFEST_HEAD = """WORKSPACE ARCHIVE — Nomad four-bounty campaign
built      : {when}
source     : {kind}
files      : {count}
uncompressed: {raw}

EXCLUDED ON PURPOSE (regenerable in one command, or not project content):
  node_modules/                 {nm}   ->  npm install   (in each package dir)
  vendor clones (venin, stoa, Claude-BugHunter) {vv}   ->  git clone --depth 1 <repo>   (see STATUS.md)
  .git/                         (history lives on GitHub, branch arena/5264eabb-ore-bound)
  dist/ build/ coverage/ .next/ target/ __pycache__/

{private_note}

QUICK START
  cat nomad-four-bounties/reports/START-HERE.md
  cat nomad-four-bounties/STATUS.md
  Venin submission (PRIVATE): nomad-four-bounties/venin-private/submission/

MANIFEST — path, bytes, sha256
"""


def build(name, include_private, kind):
    entries = list(walk(include_private))
    raw = sum(os.path.getsize(p) for _, p in entries)
    when = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    def dirsize_all(rels):
        total = 0
        for rel in rels:
            full = os.path.join(ROOT, rel)
            for b, _, fs in os.walk(full):
                for f in fs:
                    try:
                        total += os.path.getsize(os.path.join(b, f))
                    except OSError:
                        pass
        return f"{total / 1e6:.0f} MB"

    def dirsize(rel):
        full = os.path.join(ROOT, rel)
        if not os.path.isdir(full):
            return "n/a"
        total = 0
        for b, _, fs in os.walk(full):
            for f in fs:
                try:
                    total += os.path.getsize(os.path.join(b, f))
                except OSError:
                    pass
        return f"{total / 1e6:.0f} MB"

    private_note = (
        "THIS ARCHIVE CONTAINS THE PRIVATE VENIN WINNING ENTRY at nomad-four-bounties/venin-private/.\n"
        "Do not publish, post, or push it. Send the entry only to @veninlab by DM."
        if include_private
        else "This archive excludes the private Venin material. Safe to share or publish."
    )

    manifest = MANIFEST_HEAD.format(
        when=when,
        kind=kind,
        count=len(entries),
        raw=f"{raw / 1024:.0f} KB",
        nm=dirsize_all([
            "nomad-four-bounties/public/nomad-bounty-toolkit/node_modules",
            "nomad-four-bounties/upoch/node_modules",
            "nomad-four-bounties/venin-private/bounty/node_modules",
        ]),
        vv=dirsize_all([
            "nomad-four-bounties/vendor-venin",
            "nomad-four-bounties/vendor-stoa",
            "nomad-four-bounties/security-tools/Claude-BugHunter",
        ]),
        private_note=private_note,
    )
    lines = []
    for rel, path in entries:
        size = os.path.getsize(path)
        lines.append(f"{sha256(path):64s}  {size:>9d}  {rel}")
    manifest += "\n".join(lines) + "\n"

    out = os.path.join(OUT, name)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel, path in entries:
            z.write(path, rel)
        z.writestr("MANIFEST.txt", manifest)
    return out, len(entries) + 1, os.path.getsize(out)


if __name__ == "__main__":
    made = []
    made.append(build("workspace-full.zip", True, "ENTIRE workspace, INCLUDING private material"))
    made.append(build("workspace-public.zip", False, "workspace WITHOUT private material"))
    for path, n, size in made:
        print(f"{os.path.basename(path):26s} {n:4d} files  {size/1024:8.1f} KB")
