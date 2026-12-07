---
name: frontend-ui-architecture
description: "Frontend UI architecture and code organization for React and Next.js apps: where components, hooks, constants, helpers/utils, types, API calls and business logic live; how to split a component into files; feature vs shared folders; import direction and module boundaries; App Router structure (_components, route groups, layouts, the 'use client' boundary). Use this skill whenever you create a new component, page, route, hook, helper or constants file, decide where a piece of code should go, move or extract code, refactor a growing component or folder, set up a frontend project structure, or review a PR for structure — even if the user only asks 'where should this go?', 'куди це покласти?', 'як розбити компонент?', or 'is this in the right place?'. Not for render performance, hook correctness or styling details."
metadata:
  version: "1.0.0"
  updated: "2026-12-02"
  tags: react, nextjs, architecture, project-structure, colocation, folder-structure
---

# Frontend UI Architecture

How to organize a React / Next.js codebase so that a reader can guess where any piece of code
lives, and so that a change touches as few distant files as possible.

This skill is about **where code goes and how modules depend on each other**. It does not
cover how to write a component or hook well (→ `react-best-practices`), Next.js APIs, caching
or performance (→ `next-best-practices`), or tests (→ `react-testing-library`).

## The three principles everything else follows from

1. **Colocate by default.** "Place code as close to where it's relevant as possible" (Kent C.
   Dodds). Things that change together live together: a component's sub-components, helpers,
   constants, types, styles and tests sit in its folder. Code that lives far from its only
   consumer goes stale and outlives it, because nobody sees that it is unused.
2. **Promote on real reuse, not on anticipated reuse.** Code moves to a shared location
   when a *second, independent* consumer (another feature or route) actually needs it — not
   when you imagine one might. Premature sharing creates a generic API nobody asked for and
   couples features that should evolve separately.
3. **Dependencies flow one way: shared → features → app/routes.** Shared code never imports
   from a feature; a feature never imports from another feature or from the route layer.
   Composition of features happens at the route/page level. This is what keeps a feature
   deletable and a shared module safe to change.

When a rule below seems not to fit, fall back to these three.

## Step 0 — Read the project before applying anything

Existing conventions beat this skill. A codebase with one consistent (even imperfect)
structure is easier to work in than one with two "correct" ones, so adapt to what is there.

Before creating or moving files:

1. Read the package's agent guide (`AGENTS.md` / `CLAUDE.md`), `README`, and any `INSIGHTS.md`
   or architecture docs — they may already state where things go.
2. Look at 2–3 existing sibling features/components and copy their shape: folder naming
   (`kebab-case` vs `PascalCase`), file naming (`helpers.ts` vs `Foo.helpers.ts`), styling
   approach, whether an `index.ts` exists, where data hooks live.
3. Note the path aliases in `tsconfig.json` and use them the same way existing code does.
4. Only if the project has no convention for the case at hand, use the defaults below.

If the user asks you to restructure, propose the target layout and migration order first —
moving many files at once is a hard-to-review diff.

## Where does it go? — decision table

| You are adding… | Put it… | Promote / move when… |
|---|---|---|
| A component used by one parent | In the parent's folder (Next: `_components/` next to the route) | A second feature/route needs it → shared `components/` |
| A reusable, domain-free UI piece (Button, Modal, Badge) | Shared UI (`components/ui/`, design-system package) | — |
| A domain component reused across features (e.g. `UserAvatar`) | Shared `components/<name>/`, or the owning feature exposing it | — |
| A constant used by one component | Top of that file, or `constants.ts` in its folder once there are several | Used in 2+ features → shared `constants/` or the owning domain module |
| App-wide config (env-derived URLs, feature flags) | `config/` (one module that reads `process.env`) | — |
| A pure function used by one component | Same file, outside the component; `helpers.ts` in the folder once it grows or needs tests | Used by 2+ features → `lib/` or `utils/` |
| A generic, domain-free utility (`clamp`, `groupBy`) | `utils/` (or `lib/utils.ts`) | — |
| Project-specific logic about a domain concept (pricing, severity rules) | The domain/feature module that owns the concept (`features/x/model.ts`, `lib/<domain>.ts`) | — |
| A hook used by one component | Next to the component | 2+ features → shared `hooks/` |
| A data-fetching hook / query | The feature's `api/` (or project's data-hook module) | — |
| Raw HTTP client, auth headers, error normalization | One shared module (`lib/api.ts`) | — |
| Types for one component | Same file, or `types.ts` in its folder | Shared contract → shared `types/` or schema package |
| Tests | Next to the file they test (`Foo.test.tsx`) | E2E tests → project-level `e2e/` |

**"helpers" vs "utils":** helpers are project/domain-specific (know about your entities);
utils are generic and could be copied to another project. Keeping them apart stops `utils/`
from becoming a dumping ground that every feature depends on.

## Folder structure — grow it, don't pre-build it

Start flat and add structure when navigation hurts, in roughly this order:

1. One file per component, colocated helpers.
2. A folder per non-trivial component (`Foo/Foo.tsx`, `helpers.ts`, `constants.ts`, `Foo.test.tsx`).
3. Technical top-level folders for shared code: `components/`, `hooks/`, `lib/`, `utils/`, `types/`, `config/`.
4. Feature folders (`features/<domain>/…`) once there are several domains with their own
   components, data and logic.

Typical shape of a medium/large app:

```
src/
  app/            # routes, layouts, providers — composes features (Next: the App Router dir)
  features/
    <feature>/    # only the sub-folders it needs
      api/        # requests, query hooks, DTO → domain mapping
      components/
      hooks/
      model.ts    # domain logic: pure functions / types for this feature
      constants.ts
  components/     # shared UI (domain-free) and shared domain components
  hooks/          # shared hooks
  lib/            # preconfigured libraries, API client, domain helpers used app-wide
  utils/          # generic utilities
  config/         # env + app-wide settings
  types/          # shared types (if no schema/contract package)
```

A feature does not need all of these folders — create one only when it has a file to hold.
For full trees at different sizes, a Next.js variant and a worked example, read
[references/structure-examples.md](references/structure-examples.md).

**Feature vs function grouping.** Grouping by feature (bulletproof-react, Feature-Sliced
Design) scales better for multi-domain apps; grouping by function (`components/`, `hooks/`,
`helpers/`, Josh Comeau) is simpler for small apps and when features are hard to delimit. A
hybrid is the common outcome: function-grouped shared folders + feature/route folders for
domain code. Pick one per project and stay consistent.

## Splitting a component

Split when the file is hard to read without scrolling, when it does more than one job, or
when one part changes for a different reason than the rest. Line counts (~200) are a smell
signal, not a rule.

- **Sub-components** that only this component uses → files inside its folder (Next:
  nested `_components/`). Do not export them for others to reuse; once something else needs
  them, promote them deliberately.
- **Logic** (state, effects, derived values, event orchestration) → a custom hook next to the
  component (`useFindingsFilter.ts`). The component then reads as markup.
- **Pure calculations and mapping** → `helpers.ts`. Pure functions are testable without
  rendering and reusable outside React.
- **Static values** (option lists, labels, thresholds, magic numbers) → `constants.ts`.
- **Styles** → follow the project's approach (CSS module / `styles.ts` / Tailwind classes).

Recommended component folder:

```
FindingsPanel/
  FindingsPanel.tsx        # the component (name = folder name)
  FindingsPanel.test.tsx
  helpers.ts | FindingsPanel.helpers.ts   # match the project's naming
  helpers.test.ts
  constants.ts
  types.ts                 # only if types are shared within the folder
  useFindingsFilter.ts     # component-specific hook
  _components/ | parts     # private sub-components
  index.ts                 # optional: re-exports the main component only
```

One component per file (tiny private helpers in the same file are fine); file name =
component name in PascalCase.

## Where business logic lives

Think in layers (Martin Fowler / Juntao Qiu, "Modularizing React Applications"):

| Layer | Holds | Knows about React? |
|---|---|---|
| View | Components: markup, props, wiring events | Yes |
| Presentation | Custom hooks: UI state, effects, calling the layers below | Yes |
| Domain | Pure functions / classes on domain entities: rules, calculations, formatting decisions | **No** |
| Data | API client, fetch functions, DTO → domain mapping | No (query hooks wrap it) |

Practical rules:

- **Business rules go into the domain layer as plain TypeScript**, not into JSX or
  `useEffect`. "The React view is only one of the consumers of your non-view code." Plain
  functions can be unit-tested without rendering and reused elsewhere.
- **Branching on a domain value in several places** (`if (country === "JP")` in three
  files) is shotgun surgery — move the variation behind one object/map/strategy in the
  domain layer.
- **Map API responses at the edge.** DTO shapes stay in the data layer; components receive
  domain shapes. A backend rename then touches one file.
- **All network access goes through one client module** — it owns base URL, headers, error
  normalization. Components and hooks never call `fetch` directly.
- **Don't over-layer small things.** For a small, cohesive component keep logic in it —
  "keep things all together nice and tidy". Extract when logic grows, repeats, or needs tests.

Detailed patterns and a before/after refactoring: [references/business-logic-layers.md](references/business-logic-layers.md).

## Boundaries, imports and `index.ts`

- **No cross-feature imports.** If feature A needs something from feature B, either compose
  them in the route/page, or move the shared part down to a shared layer.
- **Shared never imports features or app.** If shared code needs feature knowledge, it
  takes it as a parameter/prop.
- **No layer-level barrels** (`components/index.ts`, `features/index.ts` re-exporting
  everything). They create circular imports, load every module in dev/test, and defeat tree
  shaking (TkDodo; bulletproof-react now advises importing files directly). They don't make
  anything private either.
- **A per-component `index.ts` that re-exports only the main component is acceptable** if
  the project already does it — it is a redirect, not a barrel. Never `export *` a folder's
  internals through it.
- Import via the project's path aliases for cross-folder imports; relative imports within
  a folder.
- Enforce the rules with tooling instead of memory when the project allows it:
  [references/enforcing-boundaries.md](references/enforcing-boundaries.md).

## Next.js App Router

- `app/` is the **routing and composition layer**. `page.tsx` / `layout.tsx` assemble a
  screen from components and fetch data; they should not contain business rules.
- Route-specific components go in a **private folder** `_components/` next to the route
  (`_` opts it out of routing); code shared by several routes lives outside `app/` (or in a
  top-level shared folder) — choose one strategy and be consistent.
- **Route groups** `(name)` organize routes by section or team and give a group its own
  layout without changing URLs.
- **The `"use client"` boundary goes on interactive leaves**, not on pages or layouts.
  Everything a client file imports becomes client code. To keep server-rendered parts inside
  a client wrapper, pass them as `children` / props. Context providers wrap `children` as
  deep as possible.
- Mark server-only modules (secrets, DB, data access) with `import "server-only"`; keep
  data access and authorization in one server-side data access layer.
- Server Actions: `actions.ts` with `"use server"` next to the route or in the feature;
  treat every action as a public endpoint (validate + authorize inside).

If the app is a client-side SPA in front of a separate API (mostly `"use client"`, no
actions), the route/composition and boundary rules still apply; the DAL/Actions rules don't.
Details and trees: [references/next-app-router.md](references/next-app-router.md).

## Review checklist

When reviewing or finishing a change, check:

- [ ] New files follow the project's existing naming and folder shape (Step 0).
- [ ] Every new shared module has ≥2 real consumers; single-use code is colocated.
- [ ] No import from one feature into another; no shared → feature / app imports.
- [ ] Components render; rules and calculations live in hooks/helpers/domain functions.
- [ ] API response shapes don't leak into components; network goes through the client module.
- [ ] Constants and magic values are named and placed next to their consumer.
- [ ] No new layer-level barrel / `export *`.
- [ ] Next.js: `"use client"` is on leaves; route-only components are in `_components/`.
- [ ] Moved/deleted code left no orphaned helpers, constants or tests behind.

## Common smells

| Smell | Fix |
|---|---|
| `utils/` with 40 unrelated functions, half used once | Move single-use helpers back to their consumer; split the rest by domain |
| `constants.ts` at the root holding every label in the app | Colocate per feature; keep only truly global values |
| `components/` containing page-specific components | Move into the route's `_components/` or the feature |
| `fetch` + response reshaping inside `useEffect` in a component | Fetch function in the data layer, mapping at the edge, query hook in the feature |
| Same `if (type === …)` branching in several components | One domain map/strategy |
| Feature A imports `features/b/components/X` | Compose in the page, or promote X to shared |
| `"use client"` at the top of `page.tsx` | Push it down to the interactive child |

## Sources

All sources, with what was taken from each, are listed in [README.md](README.md#sources).
