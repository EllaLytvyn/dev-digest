# Smart Diff (server) — reference
<!-- generated from: server/src/modules/smart-diff/{constants,classify,helpers,service,routes}.ts, docs/plans/smart-diff.md -->

`GET /pulls/:id/smart-diff` groups the files of a PR by role (`core`, `tests`, `wiring`, `docs`, `boilerplate`) and attaches the line numbers of findings from the latest reviews. It is a DB-only read: no LLM is called, so grouping works before the first review has run. The client side is described in [`client/docs/smart-diff.md`](../../client/docs/smart-diff.md).

## Route

| Method | Path | Params | Response |
|---|---|---|---|
| GET | `/pulls/:id/smart-diff` | `IdParams` | `SmartDiffResponse` (`@devdigest/shared`) |

Source: `server/src/modules/smart-diff/routes.ts`. The handler calls `getContext` and one `SmartDiffService.get(workspaceId, prId)`; there is no rate-limit override. The plugin is registered in `server/src/modules/index.ts`.

- A PR that is not in the caller's workspace → `NotFoundError('Pull request not found')` → 404 (`service.ts`, via `repo.getPull(workspaceId, prId)`).
- The service takes narrow deps (`getPull`, `getPrFiles`, `reviewsForPull`) and is wired to `container.reviewRepo` in `routes.ts`; no new queries or migrations were added.

## Response shape

Built by `buildSmartDiff` in `server/src/modules/smart-diff/helpers.ts`:

- `groups` always contains all five roles in display order, including empty ones (`files: []`).
- Within a group, files keep the order returned by `getPrFiles`.
- Each file: `{ path, additions, deletions, finding_lines }`. `finding_lines` is the sorted, de-duplicated `startLine` set of findings whose `file` equals the path. Findings for files outside the PR are ignored.
- `split_suggestion` is minimal: `too_big: false`, `total_lines` = sum of `additions + deletions`, `proposed_splits: []`. `pseudocode_summary` is not filled.

## Which findings count: "latest review"

`latestReviewFindings` takes reviews newest-first (as `ReviewRepository.reviewsForPull` returns them) and keeps only the first review seen for each `agentId`; reviews with `agentId = null` form one bucket. Findings of the kept reviews are merged.

The same rule is implemented on the client (`client/src/lib/findings.ts`, `latestReviewFindings`). The two copies are independent; both are covered by an equivalent test case (agent A twice, agent B, null agent) per the plan (`docs/plans/smart-diff.md` §2.2). Reason recorded in the plan: "Run all" creates one review per agent, so "only the newest row" would lose other agents' findings, and "all reviews" would duplicate findings after re-runs.

## Classification: `classifyFile(path)`

`server/src/modules/smart-diff/classify.ts` exports `classifyFile(path: string): SmartDiffRole`. It is pure: no I/O, no Fastify, Drizzle or LLM imports, and its regexes are compiled once at module load from the constant patterns in `constants.ts` (never from request input). Because it has no dependencies it can be reused outside the route (the plan lists a prompt prefilter as a future use; that is not implemented).

### Rule order (first match wins)

`CLASSIFY_RULES` in `constants.ts`:

| # | Role | Patterns |
|---|---|---|
| 1 | `boilerplate` | `*.lock`, `package-lock.json`, `pnpm-lock.yaml`, `**/dist/**`, `**/build/**`, `*.generated.*`, `*.min.js`, `*.min.css`, `*.snap`, `**/__snapshots__/**` |
| 2 | `tests` | `**/*.test.ts`, `**/*.test.tsx`, `**/*.spec.ts`, `**/*.spec.tsx`, `**/__tests__/**`, `test/**`, `tests/**`, `**/test/**`, `**/tests/**`, `e2e/**` |
| 3 | `wiring` | `index.ts`, `index.js`, `*.config.*`, `tsconfig*.json`, `.eslintrc*`, `.env*`, `docker-compose*`, `Dockerfile*`, `.github/**`, `.claude/**` |
| 4 | `docs` | `*.md`, `README*`, `CHANGELOG*`, `LICENSE*`, `docs/**` |
| — | `core` | fallback when nothing matches |

Display order (`SMART_DIFF_ROLE_ORDER`) is different: `core → tests → wiring → docs → boilerplate`.

### Pattern semantics

- A pattern without `/` is compared with the basename at any depth (`*.lock`, `index.ts`).
- A pattern with `/` is compared with the full path; `**/` means zero or more segments (`globToRegExp` turns it into `(?:.*/)?`).
- `dist/**` and `build/**` match at any depth (written as `**/dist/**`, `**/build/**`). This was an explicit user decision on 2026-12-08 (plan §2.5), so `client/dist/x.js` is `boilerplate`.
- The path is normalised first: `\` → `/` and leading `./` stripped.
- `*.config.*` needs a prefix before `.config.`, so `src/config.ts` is `core`, not `wiring`. `package.json` is also `core`.

### Contested cases

These are fixed by the table test `server/test/smart-diff-classify.test.ts`; the outcome follows from the rule order above.

| Path | Role | Why |
|---|---|---|
| `src/__tests__/__snapshots__/x.snap` | `boilerplate` | snapshots are generated output a reviewer skims, even inside a test folder — so the boilerplate rule is evaluated before `tests` |
| `.claude/skills/security/SKILL.md` | `wiring` | markdown under `.claude/` configures agent behaviour, it is not prose documentation — so `wiring` (`.claude/**`) is evaluated before `docs` (`*.md`) |
| `e2e/README.md` | `tests` | kept the course starter's decision: everything under `e2e/` belongs to the test suite, so `tests` (`e2e/**`) is evaluated before `docs` |

These outcomes are deliberate (rationale from the Smart Diff assignment brief); changing any of them means changing the rule order in `constants.ts` and the matching row of the table test.

## Tests

- `server/test/smart-diff-classify.test.ts` — `it.each` path → role table (written first).
- `server/test/smart-diff-helpers.test.ts`, `server/test/smart-diff-service.test.ts` — unit.
- `server/test/smart-diff.it.test.ts` — integration on real Postgres: 200 and 404.
- `server/test/contracts.test.ts` — `SmartDiffRole` has all five roles.

The `SmartDiffRole` enum was extended identically in both copies of `@devdigest/shared` (`server/src/vendor/shared/contracts/brief.ts` and `client/src/vendor/shared/contracts/brief.ts`).
