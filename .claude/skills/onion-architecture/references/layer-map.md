# Layer map — DevDigest backend (as of 2026-12-02)

## server/src

| Path | Layer | Notes |
|---|---|---|
| `vendor/shared/contracts/*` | Domain model | Zod schemas + inferred types. Hand-synced copy of `client/src/vendor/shared` — edit both. Do not hand-edit without coordination (root AGENTS.md). |
| `vendor/shared/adapters.ts` | Ports | `LLMProvider`, `Embedder`, `GitHubClient`, `GitClient`, `CodeIndex`, `AuthProvider`, `SecretsProvider` |
| `modules/repo-intel/types.ts` | Port | `RepoIntel` facade; reached via `container.repoIntel` |
| `modules/<m>/helpers.ts`, `pulls/status.ts`, `<m>/constants.ts` | Domain (module-local) | Pure. May import `import type` row types from the **own** module's repository |
| `modules/<m>/service.ts` | Application | Orchestration; no Fastify, no Drizzle |
| `modules/reviews/run-executor.ts`, `diff-loader.ts` | Application | Currently import `db/schema` types (baseline) |
| `modules/repo-intel/pipeline/*` | Application (indexer) | Allowed to use graphology (exception in the depcruise SDK rule) |
| `modules/<m>/repository.ts`, `reviews/repository/*.repo.ts` | Infrastructure | The only module files that import `drizzle-orm` / `db/schema` |
| `adapters/<x>/*` | Infrastructure | One SDK per adapter; mocks in `adapters/mocks.ts` |
| `db/*` | Infrastructure | `migrations/` is do-not-touch |
| `platform/*` | Infrastructure + composition root | `container.ts` = composition root; `errors.ts` is framework-agnostic and importable by services; so are the helpers with no env, SDK or DB access — `prompt.ts`, `prompt-log.ts` (pure) and `run-logger.ts` (writes only to injected sinks) |
| `modules/<m>/routes.ts`, `modules/index.ts`, `_shared/context.ts`, `_shared/schemas.ts` | Presentation | `_shared/schemas.ts` holds route param schemas |
| `server.ts`, `app.ts` | Presentation / bootstrap | |

## reviewer-core/src

Entire package = domain core (pure review engine). `src/llm/openrouter.ts` is the one allowed
adapter (imports `openai`) — kept here because the CI agent-runner consumes reviewer-core
without the server's container. Everything else (`review/`, `output/`, `prompt.ts`,
`grounding.ts`, `llm/structured.ts`) imports only `zod`, `@devdigest/shared` and itself.

## Frozen violations (baseline) and how to fix them

15 edges in `server/.dependency-cruiser-known-violations.json`:

| File | Violation | Fix |
|---|---|---|
| `modules/pulls/routes.ts` | Drizzle + schema in a route | Move queries to `ReviewRepository`/`pull.repo.ts`; create `PullsService`. Also merge the PR-sync loop with `polling/routes.ts` into one service method (INSIGHTS 2026-11-24). |
| `modules/polling/routes.ts` | Drizzle + schema in a route | Call the same `PullsService.syncFromGitHub()` |
| `modules/settings/routes.ts` | Drizzle + schema in a route | `SettingsRepository` + `SettingsService` |
| `modules/settings/feature-models.ts` | Drizzle outside repository | Move queries into `SettingsRepository` |
| `modules/workspace/routes.ts` | Drizzle + schema in a route | `WorkspaceRepository` (small) |
| `modules/reviews/run-executor.ts` | `db/schema` row types (`typeof schema.repos.$inferSelect`) | Not `repos/repository.ts` (cross-module). Use a shared domain type (`Repo`) or a narrow local interface (`{ id; clonePath; … }`) returned by `ReviewRepository` |
| `modules/reviews/diff-loader.ts` | `db/schema` | Same as above |
| `modules/repos/helpers.ts` | `db/schema` row type | `import type { RepoRow } from './repository.js'` (own module — allowed) |
| `adapters/astgrep/index.ts`, `adapters/depgraph/index.ts` | Adapter → `modules/repo-intel/constants.ts` | Pass `supportedExt` / limits through the constructor from the container, or move the constants into the adapter |

## Service-locator debt (not machine-checked)

Services currently receive the whole `Container` (`RepoService`, `AgentsService`,
`ReviewService`, `RepoIntelService` — 15 `this.container.*` uses). Rule 4 applies to **new**
services; when refactoring an existing one, replace `container` with an explicit deps object.
