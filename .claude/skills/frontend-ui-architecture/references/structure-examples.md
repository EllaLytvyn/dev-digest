# Structure examples

Read this when setting up or restructuring a project, or when you need a concrete tree to
compare against. Pick the smallest shape that fits; every level here is a response to pain at
the previous one.

## Contents
1. Small app — flat, function-grouped
2. Medium app — folder per component, shared technical folders
3. Large app — feature folders (bulletproof-react style)
4. Next.js App Router variant
5. Feature-Sliced Design mapping (when the team uses FSD)
6. Worked example: an app that already has conventions

---

## 1. Small app (a few screens, one domain)

```
src/
  App.tsx
  components/
    Header.tsx
    TodoList.tsx
    TodoItem.tsx
  hooks/
    useTodos.ts
  api.ts          # the only place that calls fetch
  utils.ts
  constants.ts
```

Fine as long as you can find things. Move on when `components/` gets long enough that
unrelated components sit side by side, or one component accumulates helpers.

## 2. Medium app (folder per non-trivial component)

```
src/
  components/
    TodoList/
      TodoList.tsx
      TodoList.test.tsx
      TodoItem.tsx          # private to TodoList
      helpers.ts            # sortTodos, groupByDate
      constants.ts          # FILTERS, EMPTY_TEXT
      index.ts              # export { TodoList } from "./TodoList";  (optional redirect)
    ui/
      Button.tsx
      Modal.tsx
  hooks/                    # only hooks used by 2+ components
  lib/
    api.ts                  # HTTP client
  utils/                    # generic: clamp, groupBy
  constants.ts              # truly global values only
```

Josh Comeau's variant of this level names files after the component
(`TodoList.helpers.ts`, `TodoList.types.ts`) so editor tabs stay distinguishable; either is
fine — match the project.

## 3. Large app — feature folders

```
src/
  app/                      # routes, providers, router — composes features
  features/
    auth/
      api/                  # login(), useSession(), DTO mapping
      components/
      hooks/
      model.ts              # pure domain rules for auth
    comments/
      api/
      components/
      model.ts
  components/               # shared UI + shared domain components
  hooks/
  lib/                      # API client, preconfigured libs (query client, i18n)
  utils/
  config/                   # env.ts — the only reader of process.env
  stores/                   # global client state, if any
  types/
  testing/                  # test utilities, mocks
```

Rules that make this work (bulletproof-react):

- "It might not be a good idea to import across the features. Instead, compose different
  features at the application level."
- Code flows one way: shared → features → app.
- You don't need every sub-folder in every feature.
- If many API calls are shared between features, a top-level `api/` folder is acceptable.

## 4. Next.js App Router variant

Strategy "split by feature or route": global shared code outside `app/` (or at the top of
it), route-specific code next to the route in private folders.

```
src/
  app/
    (marketing)/            # route group: own layout, no URL segment
      layout.tsx
      page.tsx
    (dashboard)/
      layout.tsx
      projects/
        page.tsx            # composes; fetches data; no business rules
        _components/        # private: only this route uses them
          ProjectTable/
            ProjectTable.tsx
            helpers.ts
        [id]/
          page.tsx
          _components/
          actions.ts        # "use server" — only if using Server Actions
  components/               # shared across routes
  features/                 # optional: domain modules used by several routes
  lib/
    api.ts | dal.ts         # client for an external API, or server-only data access layer
  config/
```

## 5. Feature-Sliced Design mapping

Use only if the team chose FSD; do not introduce it into an existing project unasked
("If the current architecture works, maybe it's not worth changing").

| FSD layer | Holds | Roughly equals |
|---|---|---|
| app | providers, routing, global styles | `app/` |
| pages | full pages | route `page.tsx` + its `_components` |
| widgets | large self-contained blocks | big composite components |
| features | reused user interactions with business value | `features/` |
| entities | business concepts (user, product) | domain models + their UI |
| shared | UI kit, API client, libs, config — no business domain | `components/ui`, `lib`, `utils`, `config` |

Segments inside a slice are named by purpose: `ui`, `api`, `model`, `lib`, `config` — FSD
calls `components`, `hooks`, `types` bad segment names because they describe essence, not
purpose. A slice may only import slices from layers strictly below it; same-layer imports
are not allowed. Not everything needs to be a feature.

## 6. Worked example: an app that already has conventions

A Next.js client (DevDigest `client/`) that talks to a separate API. Its conventions — not
the generic defaults — are what you follow there:

```
client/src/
  app/repos/[repoId]/pulls/[number]/
    page.tsx
    _components/
      FindingsPanel/
        FindingsPanel.tsx
        FindingsPanel.test.tsx
        helpers.ts + helpers.test.ts
        constants.ts
        styles.ts            # style objects, not CSS files
        index.ts             # redirect to the main component
        _components/SeverityFilter/   # nested private sub-component
  components/<kebab-name>/<PascalName>.tsx   # shared across routes
  lib/api.ts                 # single HTTP client (apiFetch → ApiError)
  lib/hooks/<domain>.ts      # data hooks grouped by domain
  lib/format-cost.ts         # domain helper used app-wide
  vendor/                    # vendored UI kit + shared contracts — do not restructure
```

What this shows: route-private components in `_components/`, colocated
helpers/constants/styles/tests, one API client, data hooks by domain, a vendored folder that
is off-limits. A new feature here follows this shape even where the generic default differs
(e.g. `lib/hooks/` instead of `features/x/api/`).
