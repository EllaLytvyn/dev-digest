#!/usr/bin/env bash
# Stable hash of "all open changes vs the base" — committed-not-merged + staged + unstaged +
# untracked. Used by BOTH the review (checks.mjs stamps .pr-self-review.json) and the
# PreToolUse hook (check-gate.sh detects that the content moved since the last PASS). Keep the
# two in sync by always going through this one script.
#
# Hashes base sha + the tree of the working copy (built in a throwaway index, .gitignore
# respected), so the value does not change when the same content is staged or committed —
# only when the content itself changes. (Hashing `git diff` + untracked files separately would
# flip the hash on every commit of a new file.)
#
#   bash diff-hash.sh [base-ref]   (default origin/main)
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
REF="${1:-origin/main}"
BASE="$(git merge-base "$REF" HEAD 2>/dev/null || git rev-parse HEAD)"

TMP_INDEX="$(mktemp)"
trap 'rm -f "$TMP_INDEX"' EXIT
cp "$(git rev-parse --git-path index)" "$TMP_INDEX" 2>/dev/null || true
GIT_INDEX_FILE="$TMP_INDEX" git add -A >/dev/null 2>&1
TREE="$(GIT_INDEX_FILE="$TMP_INDEX" git write-tree)"

printf '%s %s\n' "$BASE" "$TREE" | shasum -a 256 | awk '{print $1}'
