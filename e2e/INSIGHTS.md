# e2e — insights
Append-only · written by skill `engineering-insights` · a DRAFT under human review (monthly prune, git history).
Entry: `### YYYY-MM-DD · title` → do X instead of Y — why · evidence: path + symbol. Max 2 sentences.

## What Works
<!-- approaches and solutions that proved effective -->

## What Doesn't Work
<!-- dead ends and antipatterns — the most valuable section -->

## Codebase Patterns
<!-- non-default conventions, architecture decisions + their reason -->

## Tool & Library Notes
<!-- dependency quirks -->

### 2026-12-02 · Hermetic e2e: port 5433 may belong to another project
Check `docker ps` before `./scripts/e2e.sh` — another Postgres container can already publish :5433, the script's default isolated port; run `E2E_PG_PORT=5440 ./scripts/e2e.sh` instead. Evidence: `scripts/e2e.sh` (`PG_PORT`), `docker ps` port column.

## Recurring Errors & Fixes
<!-- error → cause → fix -->

### 2026-12-02 · "Could not find a production build in the '.next' directory" after e2e
`./scripts/e2e.sh` runs `next dev`, which overwrites `client/.next`, so a later `next start` fails — run `pnpm build` again (or use `next dev`) before serving the client. Evidence: `scripts/e2e.sh` (`next dev -p "$WEB_PORT"`).

## Session Notes
<!-- ### YYYY-MM-DD — 2–3 sentence summary -->

## Open Questions
<!-- unresolved items, conflicting entries to review -->
