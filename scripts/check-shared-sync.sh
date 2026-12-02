#!/usr/bin/env bash
#
# @devdigest/shared exists as two hand-synced copies (server + client). Nothing
# syncs them, so this check fails when they drift. The server copy is the
# reference (reviewer-core resolves @devdigest/shared to it as well).
#
#   ./scripts/check-shared-sync.sh
#
# Fix a failure by applying the same edit to both copies, e.g.:
#   cp server/src/vendor/shared/<file> client/src/vendor/shared/<file>

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SERVER="$ROOT/server/src/vendor/shared"
CLIENT="$ROOT/client/src/vendor/shared"

if diff -rq "$SERVER" "$CLIENT"; then
  echo "@devdigest/shared copies are identical"
else
  echo "::error::@devdigest/shared copies differ (server/src/vendor/shared vs client/src/vendor/shared) — edit both identically"
  diff -ru "$SERVER" "$CLIENT" || true
  exit 1
fi
