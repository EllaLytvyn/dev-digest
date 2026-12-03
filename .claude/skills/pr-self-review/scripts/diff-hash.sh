#!/usr/bin/env bash
# Stable hash of "all open changes vs the base" — committed-not-merged + staged + unstaged +
# untracked file contents. Used by BOTH the review (checks.mjs stamps .pr-self-review.json) and
# the PreToolUse hook (check-gate.sh detects that the diff moved since the last PASS). Keep the
# two in sync by always going through this one script.
#
#   bash diff-hash.sh [base-ref]   (default origin/main)
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
REF="${1:-origin/main}"
BASE="$(git merge-base "$REF" HEAD 2>/dev/null || git rev-parse HEAD)"

{
  git diff "$BASE"
  # untracked files: name + content, so a new file invalidates a stale PASS
  while IFS= read -r -d '' f; do
    printf '\n--- untracked: %s ---\n' "$f"
    cat -- "$f" 2>/dev/null || true
  done < <(git ls-files --others --exclude-standard -z | sort -z)
} | shasum -a 256 | awk '{print $1}'
