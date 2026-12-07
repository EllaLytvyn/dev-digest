# Enforcing boundaries with dependency-cruiser

`dependency-cruiser` is already a server dependency (the `depgraph` adapter uses its API), so
the checker costs nothing extra. Config: `server/.dependency-cruiser.cjs`. It resolves the
tsconfig path aliases, so `@devdigest/shared` and `@devdigest/reviewer-core` are followed, and
it cruises `../reviewer-core/src` in the same run.

## Commands (from `server/`)

```bash
# check (what CI runs)
pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known

# see everything, including frozen violations
pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --output-type err

# after FIXING a frozen violation — shrink the baseline
pnpm exec depcruise-baseline src ../reviewer-core/src --config .dependency-cruiser.cjs
```

`server/package.json` is skip-worktree (see CI comments), so the command is inlined in CI
instead of a `pnpm arch:check` script.

## Rules

| Rule | Forbids |
|---|---|
| `core-no-outer-layers` | `vendor/shared` or reviewer-core → `modules/`, `adapters/`, `platform/`, `db/` |
| `core-no-frameworks` | core → Fastify packages, `drizzle-orm`, `postgres` |
| `reviewer-core-sdk-only-in-llm` | reviewer-core outside `src/llm/` → any SDK |
| `routes-no-persistence` | `modules/*/routes.ts` → `db/`, `drizzle-orm`, `postgres` |
| `drizzle-only-in-repositories` | anything except repositories, `db/`, `platform/`, `adapters/`, bootstrap, tests → `drizzle-orm` / `db/schema` |
| `sdk-only-in-adapters` | anything except `adapters/`, `repo-intel/pipeline/`, tests → SDKs |
| `services-no-http` | module files other than `routes.ts`, `modules/index.ts`, `_shared/context.ts` → Fastify |
| `no-cross-module-internals` | module A → module B's `routes.ts` / `repository*` |
| `adapters-no-modules` | `adapters/` → `modules/` |

All rules were probe-tested on 2026-12-02 (a temporary file importing octokit, fastify,
another module's repository, platform/ and drizzle from the core triggered each rule).

## Baseline policy

- The baseline (`.dependency-cruiser-known-violations.json`) only shrinks.
- Regenerating it to hide a **new** violation is not allowed — fix the code or, if the rule is
  wrong, change the rule in the config with a comment explaining why, in the same PR.
- Touching a file that appears in the baseline → fix its violation in that PR when feasible.

## Adding a rule or exception

- New SDK → extend the `SDKS` regex.
- New legitimate exception → add to the rule's `pathNot` with a comment and document it in
  `SKILL.md` (as done for `reviewer-core/src/llm/` and `repo-intel/pipeline/`).
- Verify a new rule fires: create a throwaway file that violates it, run the check, delete it.
