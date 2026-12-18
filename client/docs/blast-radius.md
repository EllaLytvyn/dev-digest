# Blast Radius (client) — reference
<!-- generated from: client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/BlastCard/*, client/src/lib/hooks/{blast,pr-history,repo-intel,keys}.ts, client/src/lib/providers.tsx, client/messages/en/blast.json, docs/plans/blast-radius.md -->

The BLAST RADIUS card on the PR Overview tab shows the changed symbols of a PR, who calls them, and which endpoints and crons those callers expose, as a tree, with a graph in a separate window, with an explicit index state and a block of prior PRs. Data comes from `GET /pulls/:id/blast` and `GET /pulls/:id/history` ([server reference](../../server/docs/blast-radius.md)). No LLM is involved.

Code lives in `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/BlastCard/` (below: `BC/`). `page.tsx` → `OverviewTab` → `BlastCard` with `prId`, `repoId` and `repoFullName`.

## Card states

`BlastCard.tsx` decides what to render from `PrBlast`:

| State | Condition | Shows |
|---|---|---|
| Loading / error | `useBlast` pending / failed | skeleton / `ErrorState` with retry |
| Index unusable | `degraded` and `reason !== 'index_partial'` | `IndexNotice` only; no counters (they would read as "zero impact") |
| No symbols | no `changed_symbols` and no `downstream` | notice (if any) + `noSymbols` |
| No callers | `totals.callers === 0` | notice + `noDownstream` (count of changed symbols); with `index_partial`: `noDownstreamPartial` ("callers may be missing") |
| Normal | otherwise | notice (if `index_partial`) + counters + Graph button + tree |

"No callers" and "not indexed" are different texts on purpose: at `partial` the server may have built no graph, so zero callers can be wrong.

Below the body, separated by a divider, `PriorPrs` is always rendered, independent of the index state.

## Tree

- `BlastStats` — four counters from `blastTotals`: symbols = `downstream.length`, callers = sum of `callers_total`, unique endpoints, unique crons. `0 crons` is shown. The same numbers as the server `summary` and the MCP `totals`.
- `BlastTree` — symbols with callers first, in server order; symbols without callers go into one collapsed button "N symbols without callers" at the end.
- `BlastSymbolRow` — a button with `aria-expanded` (open by default): symbol (`name()` for functions and methods), "N callers" (`callers_total`). Inside: "Defined in …", each caller as `file:line`, "Showing N of M callers" when the list is capped, then endpoint chips (globe, accent colours) and cron chips (clock, warn colours).
- Caller links use `callerUrl` → `githubBlobUrl(repoFullName, indexed_sha, file, line)`. Without `indexed_sha` or the repo name the location is plain text: lines are valid at the indexed commit, so the link never falls back to the PR head.

## Graph

The **Graph** button next to the counters (only when there is at least one caller, `aria-haspopup="dialog"`) opens `BlastGraphDialog`: the `Modal` from `@devdigest/ui`, as wide as the four columns (`GRAPH_DIALOG_WIDTH`) but never wider than the screen, where the graph scrolls instead. Escape, the × button or a click outside closes it; focus goes into the window on open and back to the Graph button on close. The tree stays in the card.

`layoutBlastGraph` (`BC/graph-layout.ts`) is a pure function (same input, same output) that returns nodes, edges (`from` / `to` node ids), column headers, size and `shown` / `total` counts. Four columns: changed symbol → caller → endpoint, and caller → cron. Each column header shows how many nodes it draws. Only symbols with callers are drawn. A caller is one node per (file, name), with a second line `file:line`. Caller → endpoint / cron edges come only from `file_facts` of that caller's file, so the graph never invents an edge. When the limits cut something, a note shows `shown` of `total`; `total.symbols` counts symbols with callers only.

`BlastGraph.tsx` draws the SVG (`role="group"` with an `aria-label` of the counts). Every node is focusable, with the full text as its accessible name and `<title>` tooltip. Hovering or focusing a node runs `traceNode`: everything upstream and downstream of it stays lit, its edges turn accent-coloured, the rest is dimmed (`data-dim`). Siblings are not traced: hovering one caller does not light the other callers of its symbol. No links inside the SVG; the tree is the place to open a caller on GitHub.

## Resync flow

```mermaid
sequenceDiagram
  participant U as User
  participant N as IndexNotice
  participant H as useResyncIndex
  participant A as API
  U->>N: click Resync
  N->>H: start()
  H->>A: GET /repos/:id/index-state (baseline: updatedAt, lastIndexedSha)
  H->>A: POST /repos/:id/resync
  loop while running (poll)
    H->>A: GET /repos/:id/index-state
  end
  H->>A: invalidate blast query, refetch
  H-->>N: phase done, timeout or notStarted
```

`IndexNotice` shows a warning `Badge` ("Index incomplete" for `index_partial`, "Index unavailable" otherwise), the text for the reason, and a Resync button for every reason except `flag_off`. `useResyncIndex(repoId, prId)` reads the index state **before** the POST and treats the first change of `updatedAt` or `lastIndexedSha` as completion; then it invalidates `queryKeys.blast(prId)` and sets `done` once the refetch landed. Phases: `idle`, `running`, `done`, `timeout`, `notStarted`.

- `notStarted`: no baseline could be read, or the POST answered `degraded: true`.
- `timeout`: nothing changed within `RESYNC_WAIT_MS` ("did not update, check that the repository is cloned"). The server writes no state for a missing clone or a failed fetch, so this is the only signal.
- A failed POST resets to `idle`; the error is already toasted globally.
- The `done` message appears only because the notice is still there: if the refetched index is complete the notice disappears and nothing is said. A message "Index updated" was removed deliberately (`docs/plans/blast-radius.md` §8).
- The status line is `role="status"` with `aria-live="polite"`; the timer is cleared on unmount.

## Prior PRs

`PriorPrs.tsx` uses `usePrHistory` (`lib/hooks/pr-history.ts`): `retry: false`, `staleTime` 5 min, `meta: { quiet: true }`. `providers.tsx` skips the global error toast for queries with `meta.quiet === true`, so a failure is shown inline: `ApiError.code === 'config_error'` → "Add a GitHub token in Settings…", anything else → "unavailable". The block is a collapsed button with the count, then rows `#N` (link via `githubPrUrl`, plain text without a repo name), title, author · merge date, shared-file count (full list in `title`). Mutation errors still toast.

## Where things live

| What | Where |
|---|---|
| All UI strings | `client/messages/en/blast.json` (namespace `blast`; ICU plurals for counts) |
| Reason texts | `blast.reason.*`; keys in `REASON_KEYS` (`BC/constants.ts`) with `satisfies Record<BlastDegradedReason, string>`, so a new contract reason fails the build. Contract types are imported with `import type` only |
| Resync wait, usable reason, no-resync reasons | `RESYNC_WAIT_MS = 150_000` (server job hard limit is 120 s), `USABLE_REASON`, `NO_RESYNC_REASONS` in `BC/constants.ts` |
| Graph limits | `GRAPH_LIMITS` = 10 symbols, 10 callers per symbol and 30 in all, 24 endpoints + crons together (≤ 64 nodes); `GRAPH_GEOMETRY` for node size and gaps, `GRAPH_DIALOG_WIDTH` — `BC/constants.ts` |
| Caller list cap (20 per symbol) | server, `MAX_CALLERS_PER_SYMBOL`; the client only prints "Showing N of M" |
| Pure helpers | `BC/helpers.ts` (`blastTotals`, `symbolLabel`, `callerUrl`, `callerName`, `splitSymbols`, `definedIn`) |
| Styles | `BC/styles.ts` (colours only from CSS variables of `vendor/ui`) |
| Query keys | `queryKeys.blast`, `queryKeys.prHistory` in `lib/hooks/keys.ts` |

## Tests

`BlastCard.test.tsx`, `IndexNotice.test.tsx`, `PriorPrs.test.tsx`, `useResyncIndex.test.tsx`, `graph-layout.test.ts` in `BC/`; `OverviewTab.test.tsx` (a failing card does not take the other one down); `client/src/lib/providers.test.tsx` (`meta.quiet` suppresses the toast).
