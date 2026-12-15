# client (@devdigest/web) — Next.js 15 · :3000

## Before answering
Search `client/docs/`, `client/specs/`, `client/INSIGHTS.md` first.

## Conventions (not obvious from code)
- Types/contracts come from `@devdigest/shared` (Zod) — never hand-duplicate them.
- All API access goes through `src/lib/api.ts` (`apiFetch` → normalized `ApiError`).
- Tests: vitest + RTL with mocked `fetch`; no API, DB, or browser.
- Lint: `pnpm lint` (CI); `components/` and `lib/` must never import from `app/` — ESLint fails on it.

## Use when
- Page/route map, commands → read `client/README.md`
- UI kit → read `client/src/vendor/ui/README.md`
- Deep-dives → `client/docs/` · UI/flow specs → `client/specs/` · findings → `client/INSIGHTS.md`
- Smart Diff UI (role groups, findings in the diff, order/comment toggles) → read `client/docs/smart-diff.md`
- Blast Radius card (states, tree/graph, Resync, prior PRs) → read `client/docs/blast-radius.md`
- App Router, RSC boundaries, data fetching → invoke skill `next-best-practices`
- Where a file/component/helper/constant goes, splitting components, module boundaries → invoke skill `frontend-ui-architecture`
- Components, hooks, state → invoke skill `react-best-practices`
- Component/hook tests → invoke skill `react-testing-library`
