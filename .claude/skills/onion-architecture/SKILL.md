---
name: onion-architecture
description: "Enforces Onion Architecture in the DevDigest backend (server/ and reviewer-core/): the layer map, the inward-only dependency rule, and where Fastify routes, Zod contracts, Drizzle queries, external SDKs (Octokit, simple-git, OpenAI, Anthropic, ripgrep, ast-grep), jobs and DI wiring are allowed to live. Use this skill whenever you add or change a backend module, route, service, repository, adapter, port, job handler or container wiring; when you decide where backend code should go; when you move or extract backend code; and when you review a backend PR for layering — even if the user only asks 'where should this go?', 'куди це покласти?', 'can I query the DB here?' or 'is this layered correctly?'. Not for route/plugin API details (fastify-best-practices), query syntax (drizzle-orm-patterns), schema design (postgresql-table-design) or schema syntax (zod)."
metadata:
  version: "1.0.0"
  updated: "2026-12-02"
  tags: architecture, onion, hexagonal, clean-architecture, fastify, drizzle, dependency-injection, dependency-cruiser
---

# Onion Architecture (DevDigest backend)

The backend is built as concentric layers around a pure core. **Source-code dependencies point
inward only**: outer layers know about inner ones, never the reverse. Inner layers declare
interfaces (ports); outer layers implement them (adapters) and are wired together in one place
(the composition root). This makes infrastructure replaceable and the core testable without a
database, network or HTTP server.

This skill decides **where code goes and what it may import**. For how to write a route, a
query or a schema well, use `fastify-best-practices`, `drizzle-orm-patterns`,
`postgresql-table-design`, `zod`. For untrusted input and secrets, use `security`.

## Step 0 — read the local conventions

Before applying this skill, read `server/AGENTS.md` (or `reviewer-core/AGENTS.md`) and the
package's `INSIGHTS.md`. They win over anything generic here. The mapping below is already
fitted to this codebase.

## The layer map

```
        ┌──────────────────────────────────────────────────────────┐
        │ Presentation  modules/*/routes.ts · server.ts · app.ts    │  outer
        │ Infrastructure adapters/* · modules/*/repository* · db/   │  outer
        │               platform/{jobs,sse,config,…}                │
        │   ┌──────────────────────────────────────────────────┐   │
        │   │ Application  modules/*/service.ts · run-executor │   │
        │   │              diff-loader · job-handler bodies     │   │
        │   │   ┌──────────────────────────────────────────┐   │   │
        │   │   │ Ports  vendor/shared/adapters.ts          │   │   │
        │   │   │        repo-intel/types.ts (RepoIntel)    │   │   │
        │   │   │   ┌──────────────────────────────────┐   │   │   │
        │   │   │   │ Domain model                      │   │   │   │
        │   │   │   │ vendor/shared/contracts (Zod)     │   │   │   │
        │   │   │   │ reviewer-core · pure helpers      │   │   │   │
        │   │   │   └──────────────────────────────────┘   │   │   │
        │   │   └──────────────────────────────────────────┘   │   │
        │   └──────────────────────────────────────────────────┘   │
        └──────────────────────────────────────────────────────────┘
   Composition root: platform/container.ts — the only place that knows every concrete class.
```

| Layer | Lives in | May import | Must NOT import |
|---|---|---|---|
| **Domain model** | `@devdigest/shared` contracts & types; `reviewer-core/src`; pure `helpers.ts`, `status.ts`, `constants.ts` | `zod`, other domain code | Fastify, Drizzle, `db/`, `platform/`, `adapters/`, `modules/`, any SDK (exception: `reviewer-core/src/llm/`) |
| **Ports** | `vendor/shared/adapters.ts` (`LLMProvider`, `GitHubClient`, `GitClient`, `CodeIndex`, `Embedder`, `AuthProvider`, `SecretsProvider`), `repo-intel/types.ts`, `DepGraph`/`Tokenizer` types | domain types | implementations |
| **Application** | `modules/<m>/service.ts`, `reviews/run-executor.ts`, `reviews/diff-loader.ts`, job handler bodies | domain, ports, its own module's repository, `platform/errors.ts` | Fastify, `drizzle-orm`, `db/schema`, SDKs, another module's `repository`/`routes` |
| **Infrastructure** | `adapters/*`, `modules/<m>/repository.ts` + `repository/*.repo.ts`, `db/`, `platform/` (jobs, sse, config, resilience) | everything inward; its own SDK | `modules/*` (adapters), presentation |
| **Presentation** | `modules/<m>/routes.ts`, `modules/index.ts`, `_shared/context.ts`, `server.ts`, `app.ts` | Fastify, Zod schemas from shared, its own module's service | `drizzle-orm`, `db/`, SDKs, business rules |
| **Composition root** | `platform/container.ts` (+ `ContainerOverrides` for tests) | everything | — (nothing imports concrete adapters except this file and tests) |

## Rules

1. **Dependency rule.** An import may only point to the same or a more inner layer. If you
   need data or behaviour from an outer layer, declare a port (interface) in the inner layer
   and let the outer layer implement it.
2. **One home per tool:**
   - Fastify → presentation only. A handler does exactly: `getContext` → one service call →
     status code / reply. No queries, no loops over business rules, no `if` on domain state.
   - Zod → schemas live in `@devdigest/shared`; validation happens **once at the edge**
     (route `schema:` via the type provider, LLM output via `platform/structured.ts`). Inside,
     pass already-typed values. No manual `.parse(req.body)`.
   - Drizzle / `db/schema` → only `modules/<m>/repository*`, `db/`, `platform/`, adapters.
     Repositories return row types or DTOs and scope every query by `workspaceId`.
   - SDKs (Octokit, simple-git, OpenAI, Anthropic, ripgrep, ast-grep, tiktoken, graphology,
     dependency-cruiser) → only `adapters/*` behind a port (repo-intel `pipeline/` is the
     documented exception for graphology).
   - Secrets → only through `SecretsProvider`, resolved lazily in the container.
3. **Composition root.** Concrete adapters are constructed only in `platform/container.ts`.
   Modules get shared repositories via `container.agentsRepo` / `container.reviewRepo` /
   `container.repoIntel`, never by importing another module's `repository.ts`.
4. **Narrow dependencies in new code.** A new service takes what it uses through the
   constructor (`new FooService({ repo, github, jobs })`), typed by ports — not the whole
   `Container` (that is a service locator: hidden dependencies, harder tests). Existing
   services that take `Container` stay as they are until you touch them for another reason.
5. **Routes and job handlers are thin drivers.** Both are entry points: unpack input, call the
   service, map the result. Two drivers that need the same logic share a service method — never
   copy the loop (see INSIGHTS "PR-list sync is duplicated in two routes").
6. **Errors.** The domain core (`shared`, `reviewer-core`) returns values or throws plain
   domain errors. Services throw `AppError` subclasses from `platform/errors.ts`; the Fastify
   error handler maps them to HTTP. Never `reply.code()` inside a service.
7. **Transactions belong to the use case.** The service decides the unit of work; the
   repository exposes a method that runs it (`repo.withTx(async (tx) => …)` or a single
   repository method that wraps `db.transaction`). Routes never open transactions.
8. **reviewer-core stays pure.** No DB, fs, GitHub or persistence; its only side effect is an
   injected `LLMProvider`. `OpenRouterProvider` in `src/llm/` is a deliberate exception (the CI
   runner needs a ready provider) — nothing in `review/`, `output/`, `prompt.ts`,
   `grounding.ts` may import an SDK.
9. **Don't over-build.** No entity classes on top of Zod types, no repository interface while
   there is a single implementation (integration tests use real Postgres), no use-case class
   per endpoint. Add an abstraction when a second implementation or a test seam actually needs it.

## Decision table — "where does this go?"

| You are writing… | Put it in |
|---|---|
| A request/response shape, enum, DTO | `vendor/shared/contracts/*` — **both** copies (server + client) |
| A pure calculation / mapping / status derivation | `modules/<m>/helpers.ts` (or `status.ts`) — no I/O, unit-tested |
| A literal, job kind, limit | `modules/<m>/constants.ts` |
| A SQL query, upsert, join | `modules/<m>/repository.ts` |
| Orchestration: "load, decide, call GitHub, save, enqueue" | `modules/<m>/service.ts` |
| A call to a new external system | port in `vendor/shared/adapters.ts` → `adapters/<x>/` → mock in `adapters/mocks.ts` → wiring in `container.ts` |
| An HTTP endpoint | `modules/<m>/routes.ts` + 1 line in `modules/index.ts` |
| A background job | handler registered by the service; body = a service method |
| Prompt assembly, grounding, scoring | `reviewer-core/src` |

## New-feature checklist

1. Contract in `@devdigest/shared` (both copies) — `zod` skill.
2. New external system? Port → adapter → mock → container getter + override.
3. Repository (workspace-scoped) — `drizzle-orm-patterns`; table → `postgresql-table-design`.
4. Service with constructor-injected ports; pure parts go to `helpers.ts`.
5. Routes: schema from shared, `getContext`, one service call per handler.
6. Register in `modules/index.ts`.
7. Tests: service unit test with `adapters/mocks.ts`; repository `*.it.test.ts`.
8. Run the boundary check (below) — it must stay green without growing the baseline.

## Enforcement

`server/.dependency-cruiser.cjs` encodes these rules. From `server/`:

```bash
pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known
```

It runs in CI (`server-unit.yml`, typecheck job). Existing violations are frozen in
`server/.dependency-cruiser-known-violations.json`. **The baseline may only shrink**: never
regenerate it to make a new violation pass. When you fix one, regenerate with
`pnpm exec depcruise-baseline src ../reviewer-core/src --config .dependency-cruiser.cjs`.
When you touch a file listed there, fix its violation in the same PR (boy-scout rule).
Details: `references/enforcing-boundaries.md`.

## Red flags in review

- `import … from 'drizzle-orm'` or `db/schema` in `routes.ts`, `service.ts`, `helpers.ts`.
- `app.container.db` used in a route.
- `import … from 'octokit' | 'openai' | 'simple-git' | '@anthropic-ai/sdk'` outside `adapters/`.
- A service importing `fastify` types or calling `reply`.
- `import { XRepository } from '../other-module/repository.js'`.
- An adapter importing from `modules/` (pass the value in through the constructor instead).
- `new OctokitGitHubClient(…)` (any concrete adapter) outside `container.ts` and tests.
- A new service constructor taking `Container`.
- The same loop/sync logic in two routes or a route and a job.
- The baseline JSON grew in the diff.

## References

- `references/layer-map.md` — every current file mapped to its layer, the frozen violations and
  how to fix each one.
- `references/tool-rules.md` — good/bad code for Fastify, Zod, Drizzle, adapters, DI, jobs.
- `references/enforcing-boundaries.md` — the dependency-cruiser rules, baseline workflow, CI.
- `README.md` — sources (Palermo, Martin, Cockburn, Graça, Seemann, King, Fastify, Drizzle).
