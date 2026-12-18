# repo-intel — insights
Append-only · written by skill `engineering-insights` · a DRAFT under human review (monthly prune, git history).
Entry: `### YYYY-MM-DD · title` → do X instead of Y — why · evidence: path + symbol. Max 2 sentences.

## What Works
<!-- approaches and solutions that proved effective -->

## What Doesn't Work
<!-- dead ends and antipatterns — the most valuable section -->

## Codebase Patterns
<!-- non-default conventions, architecture decisions + their reason -->

### 2026-12-02 · Persist symbols with the atomic replace methods
Write a (re-)index through `replaceAllSymbols` (full) / `replaceSymbolsForFiles` (incremental), not `deleteAllForRepo` + `insertSymbols` — the pair ran as separate statements, so a failing insert wiped the previous index and readers saw it empty mid-reindex. The pipeline test stub must implement both methods. Evidence: `repository.ts` (`replaceAllSymbols`), `pipeline/full.ts`, `test/indexer-pipeline.test.ts` (`makeRepoStub`).

### 2026-12-15 · file_facts.endpoints also holds requests sent by tests
Skip test files (`classifyFile(path) === 'tests'`) before showing `factsByFile` endpoints — the extractor reads `'GET /agents/${id}'` in an `*.it.test.ts` as a route, so PR #318 showed 23 "endpoints" instead of 2. Evidence: `server/src/modules/blast/helpers.ts` (`factsOf`), `server/test/blast-service.test.ts` ("keeps test files as callers").

### 2026-12-15 · A `partial` index heals only through resyncRepo
Call `resyncRepo`, not `runIncremental`, to repair an incomplete index: with an unchanged sha the incremental pass only touches `updated_at` and the status stays `partial`. The automatic refresh is left as is on purpose, so a repo that is always partial is not rebuilt on every refresh. Evidence: `service.ts` (`resyncRepo`), `pipeline/incremental.ts` (`sha_unchanged`).

## Tool & Library Notes
<!-- dependency quirks -->

## Recurring Errors & Fixes
<!-- error → cause → fix -->

## Session Notes
<!-- ### YYYY-MM-DD — 2–3 sentence summary -->

## Open Questions
<!-- unresolved items, conflicting entries to review -->
