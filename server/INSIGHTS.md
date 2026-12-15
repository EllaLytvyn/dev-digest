# server — insights
Append-only · written by skill `engineering-insights` · a DRAFT under human review (monthly prune, git history).
Entry: `### YYYY-MM-DD · title` → do X instead of Y — why · evidence: path + symbol. Max 2 sentences.

## What Works
<!-- approaches and solutions that proved effective -->

## What Doesn't Work
<!-- dead ends and antipatterns — the most valuable section -->

### 2026-11-23 · Booting while other Docker containers hold 3000/3001
Docker Desktop auto-starts unrelated containers (here `open-webui` → :3000, `anythingllm` → :3001), so `next dev` dies with `EADDRINUSE :::3000` and `localhost:3001` may hit the wrong service. → Before `./scripts/dev.sh`, check `lsof -iTCP:3000,3001 -sTCP:LISTEN` and stop the foreign containers (ask the user first — they are other projects). Evidence: `docker ps` port column.

### 2026-11-23 · Money columns as double precision
Store USD in `numeric(p,s, { mode: 'number' })`, not `doublePrecision` — float SUM of three run costs returned `0.0006305600000000001` instead of `0.00063056`. Note `sql\`sum(numeric)\`` still comes back as a string from postgres-js, so keep `.mapWith(Number)`. Evidence: `src/db/schema/runs.ts:25` (`agentRuns.costUsd`), `src/modules/pulls/routes.ts:141`, migration `0011_boring_skreet.sql`.

### 2026-11-24 · Reviewing the seeded PR #482 always returns 0 findings
Its repo is never cloned, so the review falls back to `pr_files.patch`, which the seed leaves NULL → the agents get an empty diff. To test findings, write unified-diff hunks into `pr_files.patch` (and reset `pull_requests.last_reviewed_sha` to put the PR back in "Needs review"). Evidence: `src/modules/reviews/diff-loader.ts:37` (`diffFromPrFiles`), `src/db/seed.ts:120`, `src/modules/pulls/status.ts:51` (`deriveReviewStatus`).

### 2026-12-02 · Read-then-write agent version bump lost concurrent edits
Don't compute `version + 1` from a plain read and update in a separate statement: 5 parallel `AgentsRepository.update` calls ended at version 3 (not 6) with snapshots missing. Do the read with `.for('update')` inside the same `db.transaction` as the update and the `agent_versions` snapshot. Evidence: `src/modules/agents/repository.ts` (`update`), `test/transactions.it.test.ts` ("concurrent config edits").

### 2026-12-15 · Looking up PR history by the biggest changed files
Pick files with `deletions > 0` first: the biggest files of a PR are often new, have no history on the base branch and crowd out the modified ones, so real prior PRs came back empty (quick-blog #34). `git log` is no alternative, the clones are shallow (1 commit). Evidence: `src/modules/pr-history/helpers.ts` (`pickPaths`).

## Codebase Patterns
<!-- non-default conventions, architecture decisions + their reason -->

### 2026-11-23 · Run cost: NULL means unknown, never 0
Persist reviewer-core's `outcome.costUsd` (real OpenRouter `usage.cost`, else PriceBook) into `agent_runs.cost_usd` and write NULL for failed/cancelled/unpriced runs — the UI renders NULL as "—", so a 0 would show a fake "$0.00". Runs created before migration 0010 have NULL and cannot be recovered (the cost was never logged), so verify the feature with a NEW review run. Evidence: `src/modules/reviews/run-executor.ts:214` (`costUsd` from `outcome`).

### 2026-11-23 · @devdigest/shared is two hand-synced copies
Edit `server/src/vendor/shared` AND `client/src/vendor/shared` identically when changing a contract — nothing syncs them and they already drift (comments in `contracts/trace.ts`). Evidence: `diff -rq server/src/vendor/shared client/src/vendor/shared`.

### 2026-11-24 · PR-list sync from GitHub is duplicated in two routes
When changing which PR fields are imported, update BOTH `GET /repos/:id/pulls` (a "read" that upserts every GitHub PR on each call when a token is set) and `POST /repos/:id/poll` — they hold separate copies of the sync loop with direct Drizzle calls, not a shared service. Evidence: `src/modules/pulls/routes.ts:45` and `src/modules/polling/routes.ts:29` (`gh.listPullRequests`).

### 2026-11-24 · Review runs bypass JobRunner and run agents sequentially
Don't look for review runs in the `jobs` table or expect retry/concurrency limits: `runReview` creates `agent_runs` rows, returns run ids, then fires `void executor.executeRuns(...)`, which awaits agents one by one; crash recovery is only the boot-time stale-run reaper. Evidence: `src/modules/reviews/service.ts:133` (`runReview`), `src/modules/reviews/run-executor.ts:108` (`executeRuns`).

### 2026-12-02 · Layer boundaries are CI-checked with a shrink-only baseline
Before adding an import across layers, run `pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known` and fix the code — never regenerate `.dependency-cruiser-known-violations.json` to hide a new violation (it froze 15 existing ones: Drizzle in pulls/polling/settings/workspace routes, adapters importing repo-intel constants). Evidence: `server/.dependency-cruiser.cjs` (`forbidden`), `.github/workflows/server-unit.yml` ("Architecture boundaries").

### 2026-12-02 · New services get narrow deps, not the Container
Give a new service an explicit deps object typed by ports (`{ repo, github, jobs }`) instead of `Container` — passing the container is a service locator that hides dependencies; existing services migrate only when touched. Evidence: `src/modules/repo-intel/service.ts` (`RepoIntelService`, 15 `this.container.*` uses).

### 2026-12-02 · PR-list sync has one home: PullsService.syncFromGitHub
Supersedes: "PR-list sync from GitHub is duplicated in two routes". Change imported PR fields only in `PullsRepository.upsertFromList` — both `GET /repos/:id/pulls` and `POST /repos/:id/poll` call `PullsService.syncFromGitHub`, and modules get the repo via `container.pullsRepo`. Evidence: `src/modules/pulls/service.ts` (`syncFromGitHub`), `src/modules/polling/routes.ts`.

### 2026-12-02 · @devdigest/shared copies are now CI-checked
Supersedes: "@devdigest/shared is two hand-synced copies" (they were reconciled; the server copy is the reference). Still edit both copies, then run `./scripts/check-shared-sync.sh` — CI `shared-sync.yml` fails on any drift. Evidence: `scripts/check-shared-sync.sh`, `.github/workflows/shared-sync.yml`.

### 2026-12-02 · Multi-statement writes run in one repository-level transaction
Wrap delete-then-insert / write-then-snapshot sequences in `this.db.transaction` inside the repository method, passing helpers an `Exec = Db | Tx` handle — otherwise a failed insert leaves the old rows deleted (e.g. an empty repo index, an agent with no skills). Evidence: `src/modules/agents/repository.ts` (`Exec`, `setSkills`), `src/modules/pulls/repository.ts` (`replaceDetail`), `test/transactions.it.test.ts`.

### 2026-12-02 · RunBus drops a completed run's buffer after the retention window
Supersedes the Open Question on the RunBus leak. Expect `buffer(runId)` to be empty `COMPLETED_RUN_RETENTION_MS` (10 min) after `complete()` — persist the trace before completing (as `run-executor` does); only the run id stays in `completed` so late SSE subscribers still end. Evidence: `src/platform/sse.ts` (`RunBus.complete`), `test/run-bus.test.ts`.

### 2026-12-02 · Fire-and-forget promises must be marked `void`
Await a promise, `.catch` it, or write `void promise` when dropping it is deliberate — `pnpm lint` (typescript-eslint `no-floating-promises`, type-aware) fails CI on an unmarked one. Layering stays with dependency-cruiser, not ESLint. Evidence: `server/eslint.config.mjs`, `src/server.ts` (`void main()`), `.github/workflows/server-unit.yml` (lint step).

### 2026-12-03 · @devdigest/shared copies still drift; no CI sync check
Supersedes: the entry that says CI `shared-sync.yml` fails on drift — the reconciliation and the check were reverted (contract changes need coordination). Edit both copies identically and compare with `diff -rq server/src/vendor/shared client/src/vendor/shared`; the client copy lags in `adapters.ts`, `eval-ci.ts`, `knowledge.ts`, `productionize.ts`. Evidence: `AGENTS.md` (shared copies), `docs/improvement-plan.md` (Відкат пункту #2).

### 2026-12-03 · pr-self-review is SKILL.md + self-review.mjs + gate.mjs
Supersedes: the session note that describes `routing.json` / `report.mjs`. Run `self-review.mjs scope → checks → record`; buckets are per changed surface (ui, backend, tests, infra), and `checks` keeps the deterministic rules (secrets, one-sided `@devdigest/shared`, edited/hand-written migrations, grown depcruise baseline) because the LLM pass skips vendor, migrations, `*.md` and data JSON. Evidence: `.claude/skills/pr-self-review/scripts/self-review.mjs` (`deterministic`), `SKILL.md`.

### 2026-12-03 · pr-self-review follows the course layout (SKILL.md + routing.md + gate.md)
Supersedes: "pr-self-review is SKILL.md + self-review.mjs + gate.mjs". Procedure in `SKILL.md`, scope and file→skill map in `routing.md`, checks/catalog/state in `gate.md`; the hook is `scripts/check-gate.sh` and both it and `scripts/checks.mjs` hash the diff via the one `scripts/diff-hash.sh`, writing/reading `.pr-self-review.json`. Evidence: `.claude/skills/pr-self-review/`, `.claude/settings.json` (PreToolUse).

### 2026-12-03 · RunBus: complete() can run before the runner stops
Supersedes: "RunBus drops a completed run's buffer after the retention window". Never clear run state in `complete()` — `cancelRun` completes the bus while the runner is still live, so clearing the cancel flag there un-cancelled the run, and a fixed eviction timer deleted the buffer under a still-publishing runner (`buffers.get(runId)!` → TypeError, trace lost). Eviction now waits for `retentionMs` of no publishes and drops buffer, seq and the cancel flag together. Evidence: `src/platform/sse.ts` (`scheduleEviction`), `test/run-bus.test.ts`.

### 2026-12-03 · RunBus never evicts the cancel flag; the executor skips cancelled queued agents
Supersedes: "RunBus: complete() can run before the runner stops" (it said the flag is dropped with the buffer). Keep `cancelled` for the process lifetime — a queued agent cancelled behind a slow one publishes nothing, so a quiet-timer eviction re-enabled it and it ran, overwriting 'cancelled' with 'done'; `executeRuns` now skips a job whose run is already cancelled, and `publish()` after completion buffers without creating an emitter. Evidence: `src/platform/sse.ts` (`publish`, `scheduleEviction`), `src/modules/reviews/run-executor.ts` (`executeRuns` loop), `test/run-bus.test.ts`.

### 2026-12-03 · agent_run_skills rows exist for failed and cancelled runs too
Filter `agent_runs.status = 'done'` in every query over `agent_run_skills` — the executor writes the rows before the model call, so unfinished runs have them as well. Evidence: `src/modules/reviews/run-executor.ts` (`recordRunSkills` call), `src/modules/skills/repository.ts` (`inWindow`).

### 2026-12-03 · Delete-then-insert replace races on the primary key
Lock the parent row (`.for('no key update')`) before a delete+insert replace of link rows — a transaction alone is not enough: two overlapping `setSkills` calls both insert the same rows and one fails. Evidence: `src/modules/agents/repository.ts` (`setSkills`) / `test/agents-skills.it.test.ts` ("parallel saves").

### 2026-12-03 · Evidence lines need the commit on the row, not on the repo
Store the scanned commit next to the line numbers it belongs to (`conventions.evidence_sha`), not one sha per repo — accepted and rejected rows outlive a re-scan, so a repo-level sha makes their GitHub links point at the wrong lines. Evidence: `src/modules/conventions/repository.ts` (`saveScan`), `src/db/schema/knowledge.ts` (`evidenceSha`).

## Tool & Library Notes
<!-- dependency quirks -->

### 2026-11-23 · pnpm 12 fails install on ignored build scripts
pnpm 12 turns ignored build scripts (esbuild, ssh2, cpu-features, protobufjs) into a hard error `ERR_PNPM_IGNORED_BUILDS`; pnpm 10 only warns. → Use pnpm 10 (`npm i -g pnpm@10`). Evidence: `./scripts/dev.sh` output at "installing deps in server".

### 2026-12-02 · A wrong depcruise regex passes silently
After adding or editing a rule in `.dependency-cruiser.cjs`, prove it fires with a throwaway file that violates it, then delete the file — a mistyped `path`/`pathNot` simply matches nothing and reports "no violations". Evidence: probe files `src/modules/repos/zz-probe.ts`, `src/vendor/shared/zz-probe.ts` triggered all 6 targeted rules.

### 2026-12-02 · depcruise baseline stops matching with symlinked node_modules
Don't run the boundary check in a git worktree whose `node_modules` is a symlink to the main checkout: resolved `to` paths become `../../…/Users/…/server/node_modules/drizzle-orm/…`, `--ignore-known` no longer matches the baseline, and every frozen violation is reported as new. Use a real install, or treat such a run as a false failure. Evidence: `depcruise … --ignore-known --output-type json` in a scratch worktree reported 7 "new" violations against 0 in the main checkout.

### 2026-12-03 · A diff hash must not change when the same content is committed
Hash base sha + `git write-tree` of a throwaway index (`GIT_INDEX_FILE=tmp git add -A`) instead of `git diff "$BASE"` + untracked file contents — the latter flips when a new file goes from untracked to committed, so every commit after a review made the pr-self-review PASS "stale". Evidence: `.claude/skills/pr-self-review/scripts/diff-hash.sh`.

### 2026-12-03 · server typecheck does not cover test/ and scripts/
Run the tests (or a temporary tsconfig that extends this one) after editing `test/` or `scripts/` — `tsconfig.json` includes only `src/**`, so `pnpm typecheck` stays green on type errors there. Evidence: `server/tsconfig.json` (`include`), `scripts/fixture-test-quality-pr.ts`.

### 2026-12-03 · fflate unzipSync: put every zip limit in `filter`
Check entry count and sizes inside the `filter` callback — it sees every central-directory entry before anything is inflated, and a wanted entry is inflated into a buffer of exactly `originalSize`, so the check also bounds memory. Evidence: `src/adapters/archive/index.ts` (`readZip`), `test/archive-adapter.test.ts`.

### 2026-12-03 · Drizzle throws "No values to set" on an empty update
Return early when every optional field of a patch is absent — `.set({})` throws and the route answers 500. Evidence: `src/modules/skills/repository.ts` (`update`) / "No values to set".

### 2026-12-03 · A decorated prompt label may come back inside the model's answer
Label sampled files with the bare path, and clean paths before lookup (`cleanPath`) — with `source="file:<path>"` one scan had 7 candidates dropped for missing evidence and none kept; after removing `file:` three scans dropped 0 (the raw answer of the bad run was not saved, so the cause is inferred). Evidence: `src/modules/conventions/helpers.ts` (`cleanPath`), `service.ts` (`askModel`).

### 2026-12-08 · A skipped *.it.test.ts is not a pass — check Docker latency
Treat "N skipped" from an `*.it.test.ts` run as unverified and rerun it once `time docker info` answers in under 5s — `dockerAvailable()` gives up after 5s, so on a loaded machine (load avg ~60, `docker info` ≈ 42s) integration tests silently skip with exit 0. Evidence: `server/test/helpers/pg.ts:27` (`dockerAvailable`, `execSync('docker info', { timeout: 5000 })`); `test/smart-diff.it.test.ts` skipped under load, 2 passed once `docker info` took ~1s.

### 2026-12-08 · implementer-guard denies depcruise when the command has `2>&1`
Run the plan's `depcruise … --config .dependency-cruiser.cjs` without any redirect or pipe-to-file inside an implementer (or let the orchestrator run it) — the guard treats any `>` (incl. `2>&1`) as a shell write and denies every command that also mentions `.dependency-cruiser`. Evidence: `.claude/agents/hooks/implementer-guard.mjs:85-88` (`writes` && `touchesProtected` → "shell write into a protected path").

## Recurring Errors & Fixes
<!-- error → cause → fix -->

### 2026-11-23 · db:migrate / db:seed silently do nothing
Script prints nothing and the DB stays empty → API fails with `relation "users" does not exist`. Cause: entrypoint check `import.meta.url === \`file://${process.argv[1]}\`` — the project path contains spaces, which are `%20` in `import.meta.url` but literal in `argv[1]`. → Use `process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href`. Evidence: `src/db/migrate.ts:37`, `src/db/seed.ts:228`.

## Session Notes
<!-- ### YYYY-MM-DD — 2–3 sentence summary -->

### 2026-11-23
Booted the app from zero (pnpm 10, Docker, freed ports 3000/3001) and fixed the silent migrate/seed no-op. Created the AGENTS.md hierarchy (root + 4 packages) with per-package docs/, specs/, INSIGHTS.md and the `engineering-insights` skill.

### 2026-11-23 — M1 Run Cost Badge
Persisted per-run cost (`agent_runs.cost_usd`, migrations 0010+0011) and exposed it on `GET /pulls/:id/runs`, the run trace and a per-PR sum on `GET /repos/:id/pulls`. Reviewed against the project skills afterwards: switched the column from double precision to numeric per `postgresql-table-design`.

### 2026-11-24 — onboarding & context review
Read-only walkthrough of the architecture (DI container, modules, RunBus/SSE, review executor, repo-intel context slots) and drafted the AGENTS.md/docs/spec/INSIGHTS layout. No code changed; findings recorded as patterns and open questions below.

### 2026-12-02 — Onion Architecture skill
Created skill `onion-architecture` (layer map, per-tool rules, decision table) and encoded it in `server/.dependency-cruiser.cjs`, run in CI with a baseline of 15 existing violations. Decisions: narrow deps for new services, boy-scout fixes on touch, `reviewer-core/src/llm/` as the only SDK exception in the core.

### 2026-12-02 — PR Self Review skill
Created the manual-only, read-only skill `pr-self-review` (`.claude/skills/pr-self-review/`). It routes the local diff to the project skills via `routing.json`, runs tsc and `depcruise --ignore-known`, verifies criticals with a read-only subagent, and a script (`report.mjs`) decides PASS/BLOCKED/INCOMPLETE. `gate.mjs` can serve as a PreToolUse or pre-push hook; no hook is installed yet.

### 2026-12-02 — improvement plan, sprint 1–2
Executed `docs/improvement-plan.md` items: transactions (agents, run delete, repo-intel, PR detail), FK indexes + numeric `cost_usd` for `ci_runs`/`eval_runs` (migration `0012`), pulls/polling moved to repository + service (baseline 15 → 11), RunBus buffer eviction, shared copies reconciled + CI check. The dev DB still needs `pnpm db:migrate` for `0012`; review-run concurrency (JobRunner) was left for a team decision.

### 2026-12-03 — M2 Skills
Built the `skills` module (CRUD, body versions, 30-day stats, .md/.zip import saved disabled), skill counts and the workspace check on `/agents/:id/skills`, and `agent_run_skills` (migration `0013`). Spec: `server/specs/M2-skills.md`; Evals stay disabled until L06 and a skill change still does not bump the agent version.

### 2026-12-03 — Conventions Extractor
Built the `conventions` module (code picks files, one model call, code verifies evidence, accepted rules become a skill; migration `0014`) and tried it on `burnjohn/quick-blog`. Spec: `server/specs/M2-conventions.md`; experiment with API Contract Reviewer: `docs/labs/m2-conventions/PR.md`.

### 2026-12-08 — Smart Diff
Added `server/src/modules/smart-diff/` (pure `classifyFile` + first-match-wins rules in `constants.ts`, `GET /pulls/:id/smart-diff`, no LLM) and extended `SmartDiffRole` to five roles in both shared copies. Built via planner → 8 implementer tasks → plan-verifier ∥ architecture-reviewer (CLEAN) → doc-writer (`server/docs/smart-diff.md`).

### 2026-12-15 — Blast Radius
Extended `GET /pulls/:id/blast` to `PrBlast` (reason, `indexed_sha`, per-symbol cap), added `GET /pulls/:id/history` (one GraphQL call behind `PrHistoryReader`) and made Resync rebuild an incomplete index. Plan and its deviations: `docs/plans/blast-radius.md` (§8); good demo PRs in the dev DB are upstream #303 and #318.

## Open Questions
<!-- unresolved items, conflicting entries to review -->

- Unverified conventions from the course slides: do domain tables carry `workspace_id` with a base-repository guard? Is repo-intel accessed only via a `container.repoIntel.*` facade? Confirm in `src/platform/container.ts` before adding to `server/AGENTS.md`.
- `ci_runs.cost_usd` and eval `cost_usd` are still `double precision` while `agent_runs.cost_usd` is now `numeric(14,10)` — align them before L08 aggregates join run costs across these tables?
- 2026-11-24 · `RunBus.complete()` deletes only the emitter; `buffers`, `seq` and `completed` are never cleared, so every run's full event log stays in memory for the process lifetime. Is this a real leak on long-running dev servers — add a TTL eviction? Evidence: `src/platform/sse.ts` (`RunBus.complete`).
- 2026-12-02 · `server/tsconfig.json` uses `moduleResolution: "Bundler"`, so `tsc` accepts a relative import without `.js`; does `node dist/server.js` then fail with ERR_MODULE_NOT_FOUND (unverified, `pnpm dev` via tsx works either way)? If yes, add a lint/depcruise rule instead of relying on review (`pr-self-review` rule `TS-11`).

### 2026-12-02 · How to parallelize review runs in M7
Unverified recommendation: keep execution in `RunExecutor` with a bounded `PQueue` and retry only transient LLM errors, rather than moving runs into `JobRunner`, whose whole-handler retry would re-call the LLM (double cost) and duplicate the run's own status/trace/cancel/reaper. Confirm when M7 is built. Evidence: `src/modules/reviews/run-executor.ts` (`executeRuns` loop), `src/platform/jobs.ts` (`JobRunner`), `docs/improvement-plan.md` (Рішення #8).


### 2026-12-15 · Why can a review run hang past the 60 s LLM timeout?
A run on `openrouter/deepseek/deepseek-v4-flash` stayed `running` for 15+ min with one open TLS connection, no log line after "prompt assembly" and no retry, although `OpenAIProvider` wraps each call in `withTimeout(…, 60_000)` inside `withRetry`; it ended only via `POST /runs/:id/cancel`, and the same review then finished in 94 s. Unverified cause: the review path may not go through `withTimeout`, or the timeout does not release the pending request. Evidence: run `499a8c59…` (cancelled), `src/adapters/llm/openai.ts` (`completeStructured`, `DEFAULT_TIMEOUT`), `src/platform/resilience.ts` (`withRetry`).
