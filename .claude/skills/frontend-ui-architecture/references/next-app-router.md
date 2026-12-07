# Next.js App Router — architecture

Read this when adding routes, layouts, route-private components, Server Actions or a data
access layer, or when deciding where `"use client"` goes. Architecture only — caching,
streaming, images and bundling are in the `next-best-practices` skill.

Source: nextjs.org docs — Project structure, Server and Client Components, Route Groups,
Server Actions, Data Security.

## Contents
1. Organizing files
2. Private folders and route groups
3. The server/client boundary
4. Data access and mutations
5. SPA-style Next apps

---

## 1. Organizing files

Next.js is unopinionated. The docs list three strategies:

- **Project files outside `app/`** — `app/` holds only routing; everything else in
  `components/`, `lib/` etc. at the root (or under `src/`).
- **Shared folders at the top level of `app/`** — `app/_components`, `app/_lib`.
- **Split by feature or route** — globally shared code in a root location, specific code
  in the route segments that use it.

"Choose a strategy that works for you and your team and be consistent across the project."
Files inside `app/` can be colocated safely: a segment becomes routable only when it has a
`page.tsx` or `route.ts`.

Keep `page.tsx` and `layout.tsx` thin: they compose components and fetch data for the
route. Rules and calculations belong in domain helpers (see business-logic-layers.md).

The optional `src/` folder separates application code from config files at the root.

## 2. Private folders and route groups

- **`_folder`** opts a folder and its children out of routing. Use it for route-private
  components (`_components/`), helpers (`_lib/`) — it separates UI logic from routing logic,
  keeps internals consistent, sorts together in editors and avoids clashes with future file
  conventions.
- **`(group)`** organizes routes "by site section, intent, or team" and lets each group have
  its own `layout.tsx` without adding a URL segment. Two groups must not resolve to the same
  URL. Multiple root layouts are possible (one per group).

## 3. The server/client boundary

- `"use client"` "is used to declare a boundary between the Server and Client module
  graphs." Everything the file imports is client code too — you don't add it to every
  component.
- Put it on the **interactive leaves** ("add it to the files that define your interactive
  components instead of marking large parts of your UI as Client Components"). Example: a
  static layout that imports a client `Search` box.
- **Interleave** by passing Server Components as `children` / props into a Client
  Component (a client `<Modal>` wrapping a server-rendered `<Cart />`). They are rendered on
  the server and arrive as output, not imported into the client graph.
- Props crossing the boundary must be serializable — no functions (except Server Actions).
- **Context providers** are Client Components that wrap `children`; render them "as deep as
  possible in the tree", not around the whole `<html>`.
- `import "server-only"` in modules with secrets / DB access makes importing them from
  client code a build error; `client-only` does the reverse for `window`-dependent modules.

## 4. Data access and mutations

- For new full-stack apps the docs recommend a **Data Access Layer (DAL)**: a server-only
  internal library that does fetching and authorization and returns minimal DTOs. Only the
  DAL reads `process.env`. Components call the DAL, not the DB.
- **Server Actions** live in a file with `"use server"` at the top (every export becomes an
  action), colocated with the route (`app/<route>/actions.ts`) or in the feature. An action
  is reachable like a public endpoint — validate input and check authorization inside it.
- A common feature split: `queries.ts` (reads) and `actions.ts` (mutations) per feature.

## 5. SPA-style Next apps

If the Next app is a client in front of a separate backend (most files `"use client"`, data
via a client-side API module and hooks, no Server Actions):

- Still keep `app/` as routing + composition, `_components/` for route-private UI, shared
  components outside `app/`.
- Data goes through the single API client module and data hooks, not through a DAL.
- Don't introduce Server Actions or a DAL as part of an unrelated change — that is an
  architectural decision for the team.
