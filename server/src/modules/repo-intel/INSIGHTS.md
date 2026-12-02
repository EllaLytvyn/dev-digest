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

## Tool & Library Notes
<!-- dependency quirks -->

## Recurring Errors & Fixes
<!-- error → cause → fix -->

## Session Notes
<!-- ### YYYY-MM-DD — 2–3 sentence summary -->

## Open Questions
<!-- unresolved items, conflicting entries to review -->
