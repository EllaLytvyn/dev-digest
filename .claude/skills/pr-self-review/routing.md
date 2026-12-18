# Routing — diff scope + file→skill map

How the orchestrator decides *what* to review and *which skills* to apply. Read together with
[SKILL.md](SKILL.md) (procedure) and [gate.md](gate.md) (the gate). `scripts/checks.mjs scope`
implements §1–§2 and writes one patch file per bucket.

## 1. Diff scope

```
BASE="$(git merge-base origin/main HEAD)"     # --base <ref> overrides origin/main
```

"All open changes" = everything not yet on `main`, including the working tree:

| Source | Command |
|--------|---------|
| Committed-not-merged + staged + unstaged | `git diff "$BASE"` |
| Untracked files | `git ls-files --others --exclude-standard` |

**Review added/modified lines only.** Do not flag pre-existing problems on lines the diff
doesn't touch — even inside a changed file. Report them with `"preExisting": true`; they never
block.

### Not sent to the LLM reviewers
- `*.md`, data `*.json` (except `package.json`, `tsconfig*.json`), lockfiles.
- `**/vendor/shared/**`, `**/db/migrations/**` — do-not-touch (root `CLAUDE.md`).
- `.claude/**`, `node_modules/`, `dist/`, `.next/`.

They are **still covered by the deterministic rules** in [gate.md](gate.md) §1 — secrets,
contract drift, migrations and the boundary baseline are checked on every changed file.

## 2. Buckets

One reviewer subagent per bucket. A bucket over ~1500 changed lines is split by file.

| Bucket | Paths |
|--------|-------|
| `ui` | `client/**` except tests |
| `ui-tests` | `client/**/*.test.ts(x)` |
| `backend` | `server/**`, `reviewer-core/**`, `devdigest-mcp/**` except tests |
| `backend-tests` | `server/**/*.test.ts`, `reviewer-core/**/*.test.ts`, `devdigest-mcp/**/*.test.ts` (incl. `*.it.test.ts`) |
| `e2e` | `e2e/**` |
| `infra` | everything else reviewable: root `scripts/`, `.github/**`, root config |

## 3. Skill map

| Bucket | Skills the reviewer applies (read each `SKILL.md` first) |
|--------|-----------------------------------------------------------|
| `ui` | `frontend-ui-architecture` (where code lives, splitting, import direction) · `react-best-practices` · `next-best-practices` · `security` |
| `ui-tests` | `react-testing-library` (style-level; blocks only on the closed list) |
| `backend` | `onion-architecture` (dependency rule) · `fastify-best-practices` · `drizzle-orm-patterns` · `postgresql-table-design` (schema/index changes) · `zod` · `security` |
| `backend-tests` | `typescript-expert` — test correctness: does the test exercise what it claims |
| `e2e` | `typescript-expert` |
| `infra` | `security` (CI permissions, secrets, scripts) |

### Always feed
The touched package's `AGENTS.md` and `INSIGHTS.md` (`client/`, `server/`,
`server/src/modules/repo-intel/`, `reviewer-core/`, `e2e/`). They override generic skill advice;
each INSIGHTS entry is an extra review rule.

## 4. Contract drift (deterministic, project-specific)

`@devdigest/shared` has two copies that must stay in sync:

```
client/src/vendor/shared/**   ↔   server/src/vendor/shared/**
```

`checks.mjs` compares every touched contract file with its twin: changed on one side only and
the copies differ → CRITICAL `DNT-VENDOR-ONE-SIDED`; changed on both sides → major
`DNT-VENDOR-COORDINATION` (do-not-touch zone: name who agreed in the PR). Surface drift — never
patch one side during the review.
