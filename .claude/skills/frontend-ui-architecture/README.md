# frontend-ui-architecture

**Version:** 1.0.0 · **Updated:** 2026-12-02 · **Scope:** Frontend (React, Next.js App Router)

Agent skill for UI architecture and code organization: where components, hooks, constants,
helpers/utils, types, API calls and business logic live; how to split a component; feature
vs shared folders; import direction; App Router structure and the `"use client"` boundary.

It is deliberately general. Its first step tells the agent to read and follow the
project's existing conventions; the generic defaults apply only where a project has none.

## What it does not cover

| Topic | Skill |
|---|---|
| Writing components and hooks (purity, state, effects, memoization) | `react-best-practices` |
| Next.js APIs, caching, RSC data patterns, performance, images, fonts | `next-best-practices` |
| Component and hook tests | `react-testing-library` |
| Contracts and schemas | `zod` |

## Layout

```
frontend-ui-architecture/
  SKILL.md                          # principles, decision table, rules, checklist (loaded on trigger)
  README.md                         # this file: for humans, versioning, sources
  references/
    structure-examples.md           # trees: small / medium / large / Next.js / FSD / worked example
    business-logic-layers.md        # view → hooks → domain → data, before/after refactoring
    next-app-router.md              # _components, route groups, "use client", DAL, Server Actions
    enforcing-boundaries.md         # ESLint zones, eslint-plugin-boundaries, cycles, Steiger
```

## Versioning

Semantic versioning in the `metadata.version` field of `SKILL.md` frontmatter; keep this
file in sync.

- **MAJOR**: a rule is reversed or removed (e.g. barrels become recommended).
- **MINOR**: a new rule, section or reference file.
- **PATCH**: wording, examples, links.

### Changelog

- **1.0.0** (2026-12-02): first version. Principles (colocation, promote on real reuse,
  one-way dependencies), decision table, component splitting, business-logic layers,
  boundaries and `index.ts` policy, Next.js App Router, review checklist, 4 reference files.
  Took over "Code Organization" from `react-best-practices`.

## Sources

Legend: 🟢 official documentation · 🔵 recognised author / reference repository ·
⚪ community (only to confirm consensus) · **✔ read in full** while writing v1.0.0;
the others were checked through search excerpts.

### Folder structure and where components live

| Source | | Used for |
|---|---|---|
| [Next.js — Project structure and organization](https://nextjs.org/docs/app/getting-started/project-structure) ✔ | 🟢 | Three organization strategies, safe colocation, `_private` folders, route groups, `src/` |
| [Next.js — Colocation (v14)](https://nextjs.org/docs/14/app/building-your-application/routing/colocation) | 🟢 | Older, more detailed page on colocation |
| [React docs (legacy) — File Structure FAQ](https://legacy.reactjs.org/docs/faq-structure.html) | 🟢 | By feature or by type; avoid deep nesting; don't overthink it at the start |
| [bulletproof-react — Project Structure](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md) ✔ | 🔵 | `src/` tree, feature folders, no cross-feature imports, shared → features → app, ESLint zones, "import files directly" instead of barrels |
| [Feature-Sliced Design — Overview](https://feature-sliced.design/docs/get-started/overview) ✔ · [Layers](https://feature-sliced.design/docs/reference/layers) ✔ · [Public API](https://feature-sliced.design/docs/reference/public-api) ✔ | 🔵 | Layers, slices, purpose-named segments, import rule, public API, when FSD is not worth adopting |
| [Josh W. Comeau — Delightful React File/Directory Structure](https://www.joshwcomeau.com/react/file-structure/) ✔ | 🔵 | Grouping by function, helpers vs utils, component folder, `index.ts` as a redirect |
| [Robin Wieruch — React Folder Structure](https://www.robinwieruch.de/react-folder-structure/) | 🔵 | Growing structure step by step |
| [Nadia Makarevich — React project structure for scale](https://www.developerway.com/posts/react-project-structure) | 🔵 | Decomposition, layers, hierarchy |
| [Profy.dev — Screaming Architecture](https://profy.dev/article/react-folder-structure) | 🔵 | Structure should reveal the domain |
| [Dan Abramov — react-file-structure.surge.sh](http://react-file-structure.surge.sh/) | 🔵 | "Move files around until they feel right" — a guideline, not dogma |

### Splitting components

| Source | | Used for |
|---|---|---|
| [react.dev — Thinking in React](https://react.dev/learn/thinking-in-react) | 🟢 | Component hierarchy, single responsibility |
| [react.dev — Keeping Components Pure](https://react.dev/learn/keeping-components-pure) | 🟢 | Rendering stays pure, so logic moves out |
| [patterns.dev — Container/Presentational](https://www.patterns.dev/react/presentational-container-pattern) | 🔵 | Separating view from logic; hooks replace containers |
| [patterns.dev — Compound pattern](https://www.patterns.dev/react/compound-pattern) | 🔵 | Composite widgets with shared context |
| [Airbnb React/JSX Style Guide](https://airbnb.io/javascript/react/) | 🔵 | One component per file, PascalCase, file name = component name |

### Colocation: constants, helpers, utils, types

| Source | | Used for |
|---|---|---|
| [Kent C. Dodds — Colocation](https://kentcdodds.com/blog/colocation) ✔ | 🔵 | Core principle; colocate tests, styles, state, helpers; E2E tests stay at the root |
| [Kent C. Dodds — State Colocation will make your React app faster](https://kentcdodds.com/blog/state-colocation-will-make-your-react-app-faster) | 🔵 | Keep state where it is used |
| [TkDodo — Effective React Query Keys](https://tkdodo.eu/blog/effective-react-query-keys) | 🔵 | One query key factory per feature, not a global file |
| [TkDodo — Please Stop Using Barrel Files](https://tkdodo.eu/blog/please-stop-using-barrel-files) ✔ | 🔵 | Cycles, dev-time module loading, tree shaking; barrels give no privacy; exception: library entry points |
| [Biome — noBarrelFile](https://biomejs.dev/linter/rules/noBarrelFile/) | 🟢 | Lint rule against barrels |
| [The shared folder is not a place, it's a promise (dev.to)](https://dev.to/maximusft/the-shared-folder-is-not-a-place-its-a-promise-1d7b) | ⚪ | `shared/` needs an explicit entry rule |

### Business logic, API layer, hooks

| Source | | Used for |
|---|---|---|
| [Juntao Qiu (martinfowler.com) — Modularizing React Applications with Established UI Patterns](https://martinfowler.com/articles/modularizing-react-apps.html) ✔ | 🔵 | View / hooks / domain / data layers, strategy instead of scattered conditionals, gateway / anti-corruption layer, "not a set-in-stone rule" |
| [react.dev — Reusing Logic with Custom Hooks](https://react.dev/learn/reusing-logic-with-custom-hooks) | 🟢 | When to extract a hook; a function that calls no hooks is not a hook |
| [react.dev — You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect) | 🟢 | Derived data during render, event logic in handlers |
| [Johannes Kettmann — Path to a Clean(er) React Architecture](https://profy.dev/article/react-architecture-api-layer) · [series on dev.to](https://dev.to/jkettmann/series/27067) | 🔵 | Shared API client, fetch functions, DTO vs domain entity, business logic outside components |
| [TkDodo — Practical React Query](https://tkdodo.eu/blog/practical-react-query) | 🔵 | Custom hooks over queries, colocating queries with the feature |

### Next.js App Router

| Source | | Used for |
|---|---|---|
| [Next.js — Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) ✔ | 🟢 | `"use client"` as a boundary, on leaves; interleaving through `children`; providers deep; `server-only` |
| [Next.js — Server and Client Boundary](https://nextjs.org/docs/app/guides/server-and-client-boundary) | 🟢 | What ends up in the client graph |
| [Next.js — Composition Patterns (v14)](https://nextjs.org/docs/14/app/building-your-application/rendering/composition-patterns) | 🟢 | Wrapping third-party client components, `server-only` / `client-only` |
| [Next.js — Route Groups](https://nextjs.org/docs/app/api-reference/file-conventions/route-groups) | 🟢 | `(group)`, layouts per group, URL conflicts |
| [Next.js — Layouts and Pages](https://nextjs.org/docs/app/getting-started/layouts-and-pages) | 🟢 | What `layout` vs `page` holds |
| [Next.js — Server Actions](https://nextjs.org/docs/app/guides/server-actions) | 🟢 | `"use server"` files, `app/<route>/actions.ts`, actions as public endpoints |
| [Next.js — Data Security (Data Access Layer)](https://nextjs.org/docs/app/guides/data-security) | 🟢 | Server-only DAL, DTOs, `process.env` only in the DAL |
| [Next.js — Fetching Data](https://nextjs.org/docs/app/getting-started/fetching-data) | 🟢 | Where to fetch |
| [Robin Wieruch — Feature-based React architecture](https://www.robinwieruch.de/react-feature-architecture/) | 🔵 | `app/` for routing, `features/*/{actions,queries}` |
| [Makerkit — Next.js App Router project structure](https://makerkit.dev/blog/tutorials/nextjs-app-router-project-structure) | ⚪ | Large SaaS example |
| [freeCodeCamp — Reusable architecture for large Next.js applications](https://www.freecodecamp.org/news/reusable-architecture-for-large-nextjs-applications/) | ⚪ | Layers in large Next apps |

### Enforcing boundaries

| Source | | Used for |
|---|---|---|
| [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries) | 🟢 | Element-type import rules |
| [eslint-plugin-import — no-restricted-paths](https://github.com/import-js/eslint-plugin-import/blob/main/docs/rules/no-restricted-paths.md) | 🟢 | Folder zones; TypeScript resolver for aliases |
| [Steiger](https://github.com/feature-sliced/steiger) | 🟢 | FSD linter |

### Candidates for future versions (not used yet)

- Alex Kondov — *Tao of React* (alexkondov.com/tao-of-react), Architecture chapter.
- Juntao Qiu — *React Anti-Patterns* (Packt, 2024).
- Alan Alickovic — *React Application Architecture for Production* (Packt).
- [Qualcomm QUI — Project Structure](https://react.qui.qualcomm.com/patterns/project-structure) (FSD adaptation).
- [Test Double — React project structure guide](https://testdouble.com/insights/react-project-structure-guide).
