# client — insights
Append-only · written by skill `engineering-insights` · a DRAFT under human review (monthly prune, git history).
Entry: `### YYYY-MM-DD · title` → do X instead of Y — why · evidence: path + symbol. Max 2 sentences.

## What Works
<!-- approaches and solutions that proved effective -->

## What Doesn't Work
<!-- dead ends and antipatterns — the most valuable section -->

### 2026-11-24 · Runtime imports from @devdigest/shared break the Next build
Import only types from `@devdigest/shared` in the client (`import type`) — a value import such as `Severity.options` makes webpack fail with "Module not found: Can't resolve './contracts/findings.js'" while vitest and `tsc` stay green, because only they map the `.js` re-exports to `.ts`. Derive runtime lists locally and pin them to the contract type with `satisfies Record<Severity, true>`. Evidence: `src/vendor/shared/index.ts:17`, `src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/constants.ts:7` (`FILTER_SEVERITIES`).

## Codebase Patterns
<!-- non-default conventions, architecture decisions + their reason -->

### 2026-11-23 · Cost display goes through formatCost / RunCostBadge
Render any USD amount via `formatCost` (or `<RunCostBadge>`), which maps null/undefined to "—" and never to "$0.00" — a missing cost means "no data" (failed, unpriced or pre-M1 run), not a free run. Format matches the design: ≤4 decimals, trailing zeros trimmed (`$0.0006`, `$0.012`, `$0.06`). Evidence: `src/lib/format-cost.ts:12` (`formatCost`), `src/components/run-cost-badge/RunCostBadge.tsx`.

### 2026-11-23 · @devdigest/shared is two hand-synced copies
Edit `client/src/vendor/shared` AND `server/src/vendor/shared` identically when changing a contract — nothing syncs them and they already drift. Evidence: `diff -rq server/src/vendor/shared client/src/vendor/shared`.

### 2026-11-24 · Popovers over the PR list go through a portal, and clicks still bubble
Render hover popovers in the PR list via `createPortal` to `document.body` with `position: fixed` — the table card clips with `overflow: hidden`. React events from portal content still bubble to the row's `onClick` (navigate to PR), so stop propagation in the cell. Evidence: `src/components/findings-summary/FindingsSummary.tsx:93` (`createPortal`), `src/app/repos/[repoId]/pulls/_components/PrFindingsCell/PrFindingsCell.tsx:25`, `src/app/repos/[repoId]/pulls/styles.ts:90` (`tableCard`).

### 2026-12-02 · Finding rules live in lib/findings.ts; components/ never imports app/
Import severity order, `FILTER_SEVERITIES`, `visibleFindings`, `countBySeverity` and `lineLabel` from `@/lib/findings` — a shared component importing a route's `_components/*/helpers` breaks the shared → app direction (skill `frontend-ui-architecture`). This also moves the `FILTER_SEVERITIES` evidence of "Runtime imports from @devdigest/shared break the Next build". Evidence: `src/lib/findings.ts` (`FILTER_SEVERITIES`), `src/components/findings-summary/FindingsSummary.tsx`.

### 2026-12-02 · React Query keys only through queryKeys; no hooks barrel
Build every `queryKey` (queries and `invalidateQueries`/`removeQueries`) with the `queryKeys` factory, and import hooks from their domain file (`@/lib/hooks/core`, `…/reviews`) — `lib/hooks/index.ts` was removed. A `vi.mock` must target the same module path the component imports. Evidence: `src/lib/hooks/keys.ts` (`queryKeys`), `SettingsApiKeys.test.tsx` (`vi.mock("@/lib/hooks/core")`).

### 2026-12-02 · showcase/ and mermaid-diagram/ are not dead code
Keep `components/showcase` and `components/mermaid-diagram` even though no page imports them — the smoke test renders the showcase as the UI-kit gate, and M5 onboarding renders the mermaid `diagram` field. Evidence: `src/test/smoke.test.tsx` (`Gallery`), `src/vendor/ui/README.md` (Showcase), shared `contracts/knowledge.ts` (`diagram`).

### 2026-12-03 · Mutation errors are already toasted globally
Roll back optimistic state on error but don't toast it yourself — the `MutationCache.onError` in the app providers shows the error, so a second toast would duplicate it; a test that asserts the toast needs a QueryClient with the same `MutationCache`. Evidence: `src/lib/providers.tsx` (`MutationCache`), `SkillsTab.test.tsx`.

### 2026-12-03 · Optimistic queue: refetch only after the last queued mutation
In a mutation with `scope` (one request at a time), invalidate in `onSettled` only when `qc.isMutating({ mutationKey }) === 1` — an earlier refetch returns the server state from before the later clicks and flips them back on screen. Evidence: `src/lib/hooks/conventions.ts` (`useUpdateConvention`).

### 2026-12-15 · A query that may fail quietly needs `meta: { quiet: true }`
Set it on optional blocks (e.g. prior PRs without a GitHub token) — otherwise `QueryCache.onError` toasts every 5xx, even when the block already shows its own muted text. Evidence: `src/lib/providers.tsx` (`QueryCache`), `src/lib/hooks/pr-history.ts`.

## Tool & Library Notes
<!-- dependency quirks -->

### 2026-12-02 · next build: "The Next.js plugin was not detected in your ESLint configuration"
Register `@next/next` in a config object without `files`, and don't list `*.config.*` in `ignores` — Next checks detection by computing the config for `eslint.config.mjs` itself, so an ignored config file always looks plugin-less. Evidence: `client/eslint.config.mjs` (first plugins block), `pnpm build` output.

### 2026-12-08 · @testing-library/user-event is not installed
Use `fireEvent` from `@testing-library/react` in client tests (or add `user-event` to package.json as a deliberate change) — the `react-testing-library` skill recommends `userEvent`, and a test written that way fails on import. Evidence: `client/package.json` (no `user-event`); `FindingComment.test.tsx` first run failed on the missing module.

### 2026-12-08 · Full `pnpm test` under heavy load fails unrelated suites
Rerun a failing file in isolation (`pnpm exec vitest run <path>`) before blaming your change — at load avg ~60 the suite hits "Test timed out in 5000ms" / `findByRole` misses in SkillsList, VersionsTab, ConventionsView, Agent editor. Evidence: `SkillsList.test.tsx` failed in the full run, passed alone in 0.4s.

### 2026-12-11 · An undefined CSS variable fails silently
Take colours from `src/vendor/ui/styles.css` (`--bg-primary`, `--text-primary`; there is no `--bg` or `--text`) and look at sticky elements in a real browser — an unknown `var()` just drops the declaration, so the role header was transparent with all tests green. Evidence: `GroupSection/styles.ts` (`header`).

### 2026-12-11 · Button `active` works only with kind="tertiary"
Use `kind="tertiary"` for toggles and segmented controls — `ghost` ignores `active`, so both options look the same. Evidence: `src/vendor/ui/primitives/Button.tsx` (`kinds`).

### 2026-12-15 · An inline `border: "none"` after `borderTop` erases the line
Put the shorthand first and the side after it — in a style object the later key wins, so the card divider was invisible with all tests green. Evidence: `OverviewTab/BlastCard/styles.ts` (`divider`).

## Recurring Errors & Fixes
<!-- error → cause → fix -->

### 2026-11-24 · "Updating a style property during rerender (borderColor) when a conflicting property is set (borderLeftColor)"
`borderColor` / `borderWidth` are shorthands too: style a card with per-side longhands (`borderTopColor`…`borderLeftColor`) when one side differs and the colour changes on rerender (focus). Evidence: `src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/styles.ts:10` (`s.card`).

### 2026-12-03 · Safari: one click on a ticked checkbox toggles it twice
Put `pointerEvents: "none"` on an icon that a click unmounts inside a `<label>`-wrapped button — React removes it before the label acts, so WebKit clicks the button again (two saves, the tick stays); Chrome does not show it and scripted `el.click()` was not how it was caught, so check with real mouse events in WebKit. Evidence: `src/vendor/ui/kit/Checkbox.tsx` / two POSTs to `/agents/:id/skills` per click.

### 2026-12-08 · "MISSING_MESSAGE: Could not resolve 'prReview'" in diff-viewer tests
Pass `prReview` (from `messages/en/prReview.json`) in `NextIntlClientProvider` messages for any test that renders `DiffViewer`/`FileCard`/`CodeLine` — they now call `useTranslations("prReview")`; the test still passes but stderr fills with IntlError. Evidence: `client/src/test/smoke.test.tsx:38` (`messages={{ shell, prReview }}`).

### 2026-12-11 · Sticky element hidden under the PR header
Offset it with `top: "var(--pr-header-h, 0px)"` instead of `top: 0` — `PrDetailHeader` is sticky with z-index 5 and covers anything pinned to the top of the PR page; it publishes its height in that variable. Evidence: `PrDetailHeader.tsx` (`ResizeObserver`), `GroupSection/styles.ts`.

### 2026-12-11 — MonoLink without `href` is a `<button>`
Do not put `MonoLink` inside a clickable `<button>` header: without `href` it renders its own `<button>`, React reports invalid nesting (Next dev shows "N Issues"), and vitest still passes because it is only a console error. Use a `<span className="mono">` there. Evidence: `src/vendor/ui/primitives/MonoLink.tsx:43`, `src/components/diff-viewer/FindingComment/FindingComment.tsx` (`fs.location`).

### 2026-12-18 · A dialog must read its opener during render, not in an effect
Capture `document.activeElement` in a `useState` initializer to restore focus on close: child effects run before the parent's, so an `autoFocus` child has already moved focus and the effect saw the dialog's own element. Evidence: `OverviewTab/BlastCard/BlastGraphDialog.tsx` (`opener`), test "opens the graph in a window that Escape closes".

## Session Notes
<!-- ### YYYY-MM-DD — 2–3 sentence summary -->

### 2026-11-23 — M1 Run Cost Badge
Added run cost to the PR list (COST column between Status and Updated), the run timeline (`N tok · $X` under the time) and the trace drawer Stats (COST tile). Tests were then rewritten per the `react-testing-library` skill: text/title queries instead of `getByTestId` and DOM-structure assertions.

### 2026-11-24 — M1 Severity filter
Added per-severity counters + click filter to each run's findings list (counts follow "Hide low confidence"; AND with it), then — beyond the acceptance criteria, as shown in the assignment video — icon counts with a findings popover in the run timeline and a Findings column in the PR list. Client-only: the list reuses `GET /pulls/:id/reviews` per reviewed PR instead of changing `PrMeta`; the browser check caught a build break and a style warning that green tests missed.

### 2026-12-02 — improvement plan, frontend part
Fixed the components → app import, keyed diff files by path, added `app/error.tsx` / `not-found.tsx` / `global-error.tsx`, replaced 34 deep relative imports with `@/`, introduced the query-key factory and dropped the hooks barrel. Verified with vitest, `next build`, hermetic e2e (7/7) and a live check of the 404 page.

### 2026-12-02 — linter and deferred plan items
Added ESLint (Next rules, react-hooks, the components/lib → app import ban as an error) and `pnpm lint` in CI; fixed an `<a>`+`router.push` link (now `Link`) and a `useMemo` with a stale dependency. Showcase/mermaid were kept after the audit claim of "unused" turned out wrong.

### 2026-12-03 — M2 Skills
Added the /skills master-detail page (Config, Preview, Stats, Versions with diff and restore; Evals disabled), file import, the agent's Skills tab and skill tokens in the trace. Checked in a real browser by e2e flow `08-skills`.

### 2026-12-03 — Conventions page
Added `/repos/[repoId]/conventions` (decisions, rule editing, evidence links to GitHub, create-skill dialog) and the sidebar item. Every screen was compared with the assignment screenshots in a real browser; e2e flow `09-conventions`.

### 2026-12-08 — Smart Diff
Files changed tab now groups files by role (core → tests → wiring → docs → boilerplate) with a Smart/Original order toggle, and shows findings in the diff (group counter = files with findings, file dot, line stripe + label, inline FindingComment, outside-diff block). Docs: `client/docs/smart-diff.md`.

### 2026-12-15 — Blast Radius card
Rebuilt the card as `OverviewTab/BlastCard/` (tree, SVG graph, index notice with Resync, prior PRs). The browser check caught what 170+ green tests did not: endpoints column outside the card, an invisible divider, duplicated caller names.

## Open Questions
<!-- unresolved items, conflicting entries to review -->
