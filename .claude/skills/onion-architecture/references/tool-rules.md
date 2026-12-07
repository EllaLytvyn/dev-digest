# Tool rules with examples

All examples follow repo conventions: ESM with `.js` extensions, Zod from `@devdigest/shared`,
workspace scoping via `getContext`.

## Fastify — presentation only

**Bad** — query and business rule in the handler:

```ts
app.get('/repos/:id/pulls', { schema: { params: IdParams } }, async (req) => {
  const { workspaceId } = await getContext(app.container, req);
  const rows = await app.container.db.select().from(t.pullRequests)
    .where(and(eq(t.pullRequests.repoId, req.params.id), eq(t.pullRequests.workspaceId, workspaceId)));
  return rows.filter((r) => r.state === 'open').map(toPullDto);
});
```

**Good** — handler = context → service → reply:

```ts
export default async function pullsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createPullsService(app.container); // wiring helper, see DI below

  app.get('/repos/:id/pulls', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listOpen(workspaceId, req.params.id);
  });
}
```

- A module is one encapsulated plugin registered in `modules/index.ts`. Use `fastify-plugin`
  only for cross-cutting decorators (e.g. `app.container`), never to leak module internals.
- Status codes: either `reply.status()` in the route from a service result (`{ created }`), or
  an `AppError` subclass thrown by the service and mapped by the error handler.

## Zod — contracts in the core, validation at the edge

- Schemas live in `vendor/shared/contracts/*`; routes reference them in `schema:`; the type
  provider gives typed `req.body` — services receive typed values, never `unknown`.
- LLM output is parsed once in `platform/structured.ts` / reviewer-core `llm/structured.ts`.
- Data read from the DB is already typed by Drizzle; don't re-validate it inside services.
- Untrusted content (PR diff, repo files) is data, not instructions — see `security` skill and
  reviewer-core's `INJECTION_GUARD`.

## Drizzle — repositories only

```ts
// modules/pulls/repository.ts  (infrastructure)
export type PullRow = typeof t.pullRequests.$inferSelect;

export class PullsRepository {
  constructor(private db: Db) {}

  listByRepo(workspaceId: string, repoId: string): Promise<PullRow[]> {
    return this.db.select().from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.repoId, repoId)));
  }

  /** Unit of work owned by the caller (service). */
  withTx<T>(fn: (repo: PullsRepository) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => fn(new PullsRepository(tx as unknown as Db)));
  }
}
```

- Every query takes `workspaceId` first (tenancy guard).
- Row types leave the repository only as `import type` within the **same** module; across
  modules and to the client, map to a shared DTO in `helpers.ts` (`toRepoDto`).
- Money: `numeric(…, { mode: 'number' })`; `sum()` needs `.mapWith(Number)` (server INSIGHTS).
- Schema change: `db/schema/` → `pnpm db:generate` → new migration. Never edit old migrations.

## External SDKs — adapters behind ports

```ts
// vendor/shared/adapters.ts  (port — inner)
export interface IssueTracker { createIssue(input: NewIssue): Promise<{ url: string }> }

// adapters/issues/linear.ts  (adapter — outer)
import { LinearClient } from '@linear/sdk';
export class LinearIssueTracker implements IssueTracker { /* … */ }

// adapters/mocks.ts
export class MockIssueTracker implements IssueTracker { /* … */ }

// platform/container.ts  (composition root)
get issues(): IssueTracker {
  return (this._issues ??= this.overrides.issues ?? new LinearIssueTracker(/* key via SecretsProvider */));
}
```

Add the new package to the `SDKS` regex in `server/.dependency-cruiser.cjs`.

## DI — composition root + narrow dependencies

**Bad (new code)** — service locator:

```ts
export class PullsService {
  constructor(private container: Container) {}
  async sync(ws: string, id: string) { await this.container.github.listPullRequests(/* … */); }
}
```

**Good** — explicit deps typed by ports; the route/plugin does the wiring:

```ts
export interface PullsDeps { repo: PullsRepository; github: GitHubClient; jobs: JobRunner }

export class PullsService {
  constructor(private deps: PullsDeps) {}
}

export const createPullsService = (c: Container) =>
  new PullsService({ repo: new PullsRepository(c.db), github: c.github, jobs: c.jobs });
```

Tests: `new PullsService({ repo: fakeRepo, github: new MockGitHubClient(), jobs })` — no
container needed. Getters on the container stay lazy so missing secrets fail only when used.

## Jobs, SSE, background work

- `JobRunner.register(kind, handler)` is called by the service; the handler body is one service
  method (`runCloneJob`) — the same thin-driver rule as routes.
- Never trust job payload fields that were user input when enqueued; rebuild from validated
  ids (see `RepoService.runCloneJob`).
- Review runs bypass JobRunner (`void executor.executeRuns(...)`) — known, see server INSIGHTS.
- `RunBus` (SSE) is infrastructure; services publish events through it, routes only stream.

## reviewer-core

- Inputs arrive as resolved strings/objects (skills, memory, specs) — the caller (server
  service) does slug → body resolution.
- The grounding gate and `INJECTION_GUARD` are core domain rules; don't bypass them in the
  server.
