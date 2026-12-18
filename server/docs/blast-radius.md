# Blast Radius (server) — reference
<!-- generated from: server/src/modules/blast/{helpers,service,routes}.ts, server/src/modules/pr-history/{constants,helpers,service,routes}.ts, server/src/adapters/github/pr-history.ts, server/src/modules/repo-intel/{constants,service}.ts, server/src/vendor/shared/contracts/brief.ts, docs/plans/blast-radius.md -->

`GET /pulls/:id/blast` answers "what can this PR break?" from the repo index: changed symbols, who calls them, and which endpoints and crons those callers expose. It is a DB-only read: no AST rebuild, no LLM, no GitHub call. `GET /pulls/:id/history` is a separate route that lists earlier merged PRs touching the same files. The client side is in [`client/docs/blast-radius.md`](../../client/docs/blast-radius.md); the MCP tool `get_blast_radius` returns the same numbers ([`devdigest-mcp/README.md`](../../devdigest-mcp/README.md)).

## Routes

| Method | Path | Params | Response | Notes |
|---|---|---|---|---|
| GET | `/pulls/:id/blast` | `IdParams` | `PrBlast` | no rate-limit override |
| GET | `/pulls/:id/history` | `IdParams` | `PrHistory` | 30 requests / minute |

Sources: `modules/blast/routes.ts`, `modules/pr-history/routes.ts`; both are one `getContext` plus one service call. A PR outside the caller's workspace → `NotFoundError('Pull request not found')` → 404 on both routes.

## `GET /pulls/:id/blast`

### Response: `PrBlast`

`PrBlast` extends `BlastRadius` (`server/src/vendor/shared/contracts/brief.ts`, identical in the client copy), so it is still assignable to the old type.

| Field | Meaning |
|---|---|
| `changed_symbols` | `{ name, file, kind }` of indexed symbols in the changed files |
| `downstream[]` | one entry per symbol **name**: `symbol`, `callers` (capped), `callers_total` (exact), `endpoints_affected`, `crons_affected` |
| `file_facts[]` | `{ file, endpoints, crons }` for files of the **listed** callers that expose any; lets a client draw caller → endpoint links without guessing |
| `summary` | `"N changed symbols, M callers."` (M = sum of `callers_total`), plus a note when the index is partial |
| `degraded` / `reason` | `degraded === (reason !== null)`; `reason` is `flag_off`, `index_failed`, `index_partial`, `repo_too_large` or `no_data` |
| `indexed_sha` | commit the index was built at, or `null` |

Line numbers in `callers` are valid at `indexed_sha`, not at the PR head. Clients must link to that commit.

### Flow

```mermaid
flowchart TD
  A["get(workspaceId, prId)"] --> B["getPull → 404 if foreign"]
  B --> C["getIndexState"]
  C --> D{"blastReason"}
  D -->|"null or index_partial"| E["facade getBlastRadius<br/>maxCallers: Infinity"]
  D -->|"flag_off, index_failed,<br/>repo_too_large, no_data"| F["emptyPrBlast(reason)<br/>facade not called"]
  E -->|"facade degraded"| F
  E --> G["toPrBlast: group, cap, sort"]
  G --> H["one blast_radius log record"]
  F --> H
```

The service reads the index state first and derives the reason from it (`blastReason` in `helpers.ts`). The facade is called only when the index is readable (`full` or `partial`); otherwise it would grep the clone once per symbol, so the service returns an empty map with the reason instead. A PR with no files skips the facade and yields the "no indexed symbols" summary. If the facade itself reports `degraded` (the index vanished between the two reads), the response is an empty map with its `reason ?? 'no_data'`. The diagram does not show the zero-files shortcut.

### Reasons

`blastReason(indexEnabled, state)`:

| Condition | `reason` |
|---|---|
| `REPO_INTEL_ENABLED` off | `flag_off` |
| status `full` | `null` |
| status `partial` | `index_partial` |
| status `failed` | `state.degradedReason ?? 'index_failed'` |
| anything else | `state.degradedReason ?? 'no_data'` |

The reason is derived from the index state, not from the facade result, because the facade reports `degraded: false` for a `partial` index. `partial` is the only reason that still returns data. Every other reason has its own `summary` text (`REASON_SUMMARY`).

### Grouping: flat callers → per symbol (`toPrBlast`)

The repo-intel facade returns a flat list of callers; `toPrBlast` turns it into `downstream`:

- One entry per changed symbol **name**. The index links callers to a name, so same-named symbols from two files share one entry.
- A caller whose file declares that symbol is dropped (the declaring file does not call itself).
- Callers are sorted by `rank` descending, then file, then line. `callers_total`, endpoints and crons are computed from **all** callers; only then is the list cut to `MAX_CALLERS_PER_SYMBOL` (20, `repo-intel/constants.ts`). So a 25th caller still contributes its endpoints.
- `downstream` order: symbols with callers first; then highest caller rank, `callers_total`, name.
- "Caller" is a unique (file, enclosing symbol) pair per changed symbol, not every call site.
- The cap is applied by `toPrBlast`, not by the facade (`maxCallers: Infinity`), because the facade would cut all callers together instead of per symbol.

### Test files

Test files stay in the caller list but expose no endpoints or crons: `classifyFile(file) === 'tests'` (the Smart Diff rule, see [`smart-diff.md`](smart-diff.md)) makes `factsOf` return nothing. Requests sent by a test look like route declarations to the indexer; without this rule one PR showed 23 "endpoints", 2 of them real (`docs/plans/blast-radius.md` §8).

### Log record

One `info` record per successful request, `msg: 'blast radius served'`:

`event: 'blast_radius'`, `pr_id`, `repo_id`, `index_status`, `index_read` (was the facade called), `indexed_sha`, `reason`, `symbols`, `callers`, `endpoints`, `crons`, `duration_ms`.

It carries no symbol names, paths or endpoints. The service takes the logger as a `BlastLog` argument (`info(fields, msg)`); the route passes `req.log`. Errors (404) produce no record.

## `GET /pulls/:id/history`

Merged PRs that touched the same files, for the "Prior PRs" block.

- **One GraphQL request** to GitHub (`OctokitPrHistoryReader.mergedPrsTouching`, `adapters/github/pr-history.ts`). The query text depends only on the number of files; owner, name, `refs/heads/<base>`, paths and limits go as GraphQL variables, never into the query string. Per file it reads `history(first: $commits, path: …)` and each commit's `associatedPullRequests` (5 per commit).
- **Limits** (`modules/pr-history/constants.ts`): `MAX_HISTORY_FILES = 10`, `COMMITS_PER_FILE = 10`, `MAX_PRIOR_PRS = 10`.
- **File choice** (`pickPaths`): files with deletions first (they exist on the base branch; new files usually have no history there), then the largest change (additions + deletions), then path.
- **Filtering:** PRs without `mergedAt` and PRs from another repository (forks, compared by `nameWithOwner`) are dropped; a missing author becomes `ghost`; `ref: null` or no paths → empty list (no request when there are no paths).
- **Result** (`toPrHistory`): grouped by PR number, `files_overlap` without repeats, newest `merged_at` first, `notes: ''`, the PR itself excluded, cut to 10.
- **Resilience:** `withRetry({ retries: 1 })` plus `withTimeout` of 15 s. The reader comes from `container.prHistory()`, created lazily.
- A PR without files returns `{ history: [] }` without touching GitHub.

### Errors

| Case | Result |
|---|---|
| No GitHub token | `ConfigError` (`config_error`, 500) from the container |
| Any `AppError` | passed through |
| Anything else from GitHub | `ExternalServiceError('Could not load pull request history from GitHub')` (502); one `warn` with `pr_id`, HTTP status and error name only |

The 502 carries no GitHub text. The history route failing never affects `/blast`.

## Resync rebuilds an incomplete index

The card's Resync button calls `POST /repos/:id/resync` (`repo-intel`). `RepoIntelService.resyncRepo` fetches the clone, then reads the stored index state: if a row exists and its status is not `full` (e.g. `partial`), it runs a **full** reindex; otherwise an incremental refresh. Before this change an unchanged sha only touched `updated_at`, so `partial` never healed. A repository too large to index finishes `partial` again. The automatic refresh stays incremental-only, so a permanently partial repo is not reindexed on every refresh. Without a clone or after a failed fetch the result is degraded and the state row is not changed.

## Tests

- `server/test/blast-service.test.ts` — grouping, cap, order, reasons, log record.
- `server/test/blast.it.test.ts` — real Postgres: `partial` → 200 and `PrBlast` parses; no state row → `no_data`; unknown uuid → 404.
- `server/test/pr-history.test.ts`, `server/test/pr-history.it.test.ts` — adapter, helpers, service; route 200 / `config_error` / 404.
- `server/test/repo-intel-resync.test.ts` — `partial` + unchanged sha → full index.
- `server/test/contracts.test.ts` — `PrBlast` schema.
