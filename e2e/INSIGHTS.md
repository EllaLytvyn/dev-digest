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

### 2026-12-03 · Test browser cannot read files under ~/Desktop on macOS
Build the upload in the page (`eval` with `DataTransfer` + a `change` event) instead of `agent-browser upload` — macOS privacy makes FileReader fail with `NotReadableError` for files in this repo, while the same file outside Desktop reads fine. Evidence: `specs/08-skills.flow.json` ("pick an in-memory edge-cases.md").

## Recurring Errors & Fixes
<!-- error → cause → fix -->

### 2026-12-02 · "Could not find a production build in the '.next' directory" after e2e
`./scripts/e2e.sh` runs `next dev`, which overwrites `client/.next`, so a later `next start` fails — run `pnpm build` again (or use `next dev`) before serving the client. Evidence: `scripts/e2e.sh` (`next dev -p "$WEB_PORT"`).

### 2026-12-03 · `wait --text` misses a heading that is on screen
Wait for the text as rendered: a heading with CSS `text-transform: uppercase` matches only in upper case ("AGENTS USING THIS SKILL"), and `wait --url` takes a plain substring, not a glob. Evidence: `specs/08-skills.flow.json`.

### 2026-12-03 · A running client on :3000 loses its API after e2e
Run `./scripts/e2e.sh` from a copy of the repo (`cp -Rc`) while the user's `next dev` is up — both write `client/.next`, so the live pages get `localhost:3101` baked in and call a server that is already stopped; otherwise restart the client with a clean `.next`. Evidence: `grep -rl "localhost:3101" client/.next/static/chunks` / `client/src/lib/api.ts:5` (`API_BASE`).

## Session Notes
<!-- ### YYYY-MM-DD — 2–3 sentence summary -->

## Open Questions
<!-- unresolved items, conflicting entries to review -->
