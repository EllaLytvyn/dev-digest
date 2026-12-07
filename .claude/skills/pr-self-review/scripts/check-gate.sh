#!/usr/bin/env bash
# PreToolUse hook (matcher: Bash). Denies git push / gh pr create|merge|ready unless a fresh
# pr-self-review PASS is on record for the CURRENT diff. It never runs the review itself — it
# only enforces that one ran and passed. Wired in .claude/settings.json.
#
# Decision model (exit 2 = deny, stderr shown to the agent; exit 0 = allow):
#   - command isn't a push/PR command ............ allow
#   - PR_SELF_REVIEW_OVERRIDE set ................ allow (logged)
#   - no state file .............................. deny  (run /pr-self-review first)
#   - last run was --quick ....................... deny
#   - verdict BLOCKED / INCOMPLETE ............... deny
#   - diff moved since the review (stale) ........ deny
#   - PASS + hash matches ........................ allow
#   - any internal error ......................... allow (fail-open: never brick the workflow)
set -uo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
input="$(cat)"
cmd="$(printf '%s' "$input" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).tool_input?.command??""))}catch{}})' 2>/dev/null)" || exit 0

case "$cmd" in
  *"git push"*|*"gh pr create"*|*"gh pr merge"*|*"gh pr ready"*) ;;
  *) exit 0 ;;
esac

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0
STATE="$ROOT/.pr-self-review.json"
HINT='Run /pr-self-review before pushing or opening a PR (or set PR_SELF_REVIEW_OVERRIDE="reason" — logged).'
deny() { echo "⛔ pr-self-review: $1" >&2; echo "   $HINT" >&2; exit 2; }

# Override: env of the hook process, or an inline assignment in the command itself.
reason="${PR_SELF_REVIEW_OVERRIDE:-}"
if [ -z "$reason" ] && [[ "$cmd" =~ PR_SELF_REVIEW_OVERRIDE=(\"[^\"]*\"|\'[^\']*\'|[^[:space:]]+) ]]; then
  reason="${BASH_REMATCH[1]//[\"\']/}"
fi
if [ -n "$reason" ]; then
  mkdir -p "$ROOT/.devdigest/self-review" 2>/dev/null
  printf '%s\t%s\t%s\n' "$(date -u +%FT%TZ)" "$reason" "$cmd" >> "$ROOT/.devdigest/self-review/overrides.log" 2>/dev/null
  echo "pr-self-review: overridden — reason: $reason" >&2
  exit 0
fi

[ -f "$STATE" ] || deny "no review on record for this branch."

# verdict<TAB>mode<TAB>diffHash<TAB>baseRef from the state file
fields="$(node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write([j.verdict,j.mode,j.diffHash,j.base?.ref??"origin/main"].join("\t"))}catch{}' "$STATE" 2>/dev/null)" || exit 0
IFS=$'\t' read -r verdict mode hash baseref <<< "$fields"
[ -n "${verdict:-}" ] || exit 0   # unreadable state → fail-open

[ "$mode" = "full" ] || deny "the last run was --quick (no skill review)."
[ "$verdict" = "PASS" ] || deny "last review is $verdict — see the report in .devdigest/self-review/."
now="$(bash "$DIR/diff-hash.sh" "$baseref" 2>/dev/null)" || exit 0
[ "$now" = "$hash" ] || deny "the changes differ from what was reviewed (stale review)."
exit 0
