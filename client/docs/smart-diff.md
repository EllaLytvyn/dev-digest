# Smart Diff (client) — reference
<!-- generated from: client/src/components/diff-viewer/{constants,grouping,findings}.ts, GroupSection, FindingComment, OutsideDiffFindings, FileCard, CodeLine, DiffViewer, styles.ts; client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx, page.tsx; client/src/lib/{findings.ts,hooks/smart-diff.ts}; docs/plans/smart-diff.md -->

The "Files changed" tab groups PR files by role and shows findings of the latest review directly in the diff. Grouping data comes from `GET /pulls/:id/smart-diff` ([server reference](../../server/docs/smart-diff.md)); finding comments come from the reviews list.

## Data flow

```mermaid
flowchart LR
  FILES["pr.files<br/>(patch, lines)"] --> DT
  SDQ["usePrSmartDiff<br/>GET /pulls/:id/smart-diff<br/>roles + finding_lines"] --> DT
  REV["usePrReviews<br/>latestReviewFindings"] --> DT
  DT["DiffTab<br/>order · show-comments state"] --> DV["DiffViewer"]
  DV -->|"order=smart + smartDiff"| GRP["groupFiles → GroupSection<br/>per non-empty role"]
  DV -->|"otherwise"| FLAT["flat list in files order"]
  GRP --> FC["FileCard"]
  FLAT --> FC
  FC --> CL["CodeLine<br/>stripe · label · FindingComment"]
  FC --> OUT["OutsideDiffFindings"]
```

`DiffTab` loads three inputs: `pr.files` (patches), the smart-diff query (roles and `finding_lines` per file) and the reviews list. `DiffViewer` either groups files into role sections or renders a flat list; both paths render `FileCard`s. Group-level and file-level indicators are derived from `finding_lines`; the finding comments under lines and in the outside-diff block are derived from the reviews list. No LLM is involved on this path.

## Components (`client/src/components/diff-viewer/`)

| Piece | File | Role |
|---|---|---|
| `GroupSection` | `GroupSection/GroupSection.tsx` | Sticky, collapsible role header (`aria-expanded`) + the group's `FileCard`s. `docs` and `boilerplate` start collapsed (`COLLAPSED_ROLES`). |
| `grouping.ts` | `grouping.ts` | `groupFiles(smartDiff, files)`, `findingPaths(smartDiff)`. |
| `findings.ts` | `findings.ts` | `DiffFindingApi`, `findingKey`, `partitionFindings`, `topSeverity`. |
| `FindingComment` | `FindingComment/FindingComment.tsx` | Finding under a line: severity badge, title, rationale and suggestion via `Markdown`, Accept/Dismiss, collapsible by clicking the header (expanded by default). A simplified copy of `FindingCard`, because `components/` cannot import from `app/`. |
| `OutsideDiffFindings` | `OutsideDiffFindings/OutsideDiffFindings.tsx` | Block at the end of a file for findings whose line is not in the patch. |
| `ROLE_ORDER`, `ROLE_LABEL_KEY`, `DiffOrder` | `constants.ts` | Display order `core → tests → wiring → docs → boilerplate`, label keys, `"smart" \| "original"`. |

`DiffViewer` props: `files`, `commenting?`, `findings?`, `smartDiff?`, `order?` (default `"original"`, so callers without the new props keep the flat list).

### Grouping rules (`groupFiles`)

- Roles and their order come from the smart-diff response; patches and lines come from `pr.files`, matched by `path`.
- Empty groups are dropped (the server returns all five; the UI renders only non-empty ones).
- A file present in `pr.files` but missing from the smart-diff goes to `core`.
- File order within a group is the input `files` order (not sorted by path).
- While the smart-diff query is loading or failed, `smartDiff` is `null` and the flat list is shown.

## DiffTab (`DiffTab/DiffTab.tsx`)

- **Order toggle:** two ghost buttons, "Smart order" (default) and "Original order", in a `role="group"` with `aria-pressed`.
- **Comment visibility:** one toggle for GitHub comments and findings. `showComments = override ?? latestFindings.length > 0` — shown by default when the latest review has findings, hidden otherwise; a click sets the override. Posting a comment sets the override to `true`. The button label shows the count of GitHub comments plus findings and appears only when that count is above zero.
- **No review yet:** when the reviews list is loaded and empty, the tab shows the `smartDiff.reviewNotRun` message.
- **Accept/Dismiss:** `useFindingAction().mutate({ findingId, action, prId })`; `pendingId` marks the finding whose mutation is in flight. Accepted and dismissed findings still count in indicators and are shown (dismissed with a line-through title).
- **Latest review:** `latestReviewFindings` in `client/src/lib/findings.ts` — newest review of each `agent_id` (null = one bucket), input newest-first. Same rule as on the server.

## Findings indicators

| Where | What | Source |
|---|---|---|
| Group header | Red dot + number of **files** in the group with at least one finding line (not the number of findings; a file with three `finding_lines` counts once), placed before "N files". Hidden when 0. | `finding_lines` of smart-diff |
| File card header | Red dot without a number, before the GitHub comment counter; `role="img"` labelled "This file has review findings". | `finding_lines` of smart-diff |
| Code line | 3 px left stripe in the colour of the most severe finding on the line, plus a right-hand label `blocker` / `warning` / `suggestion` (`CRITICAL` / `WARNING` / `SUGGESTION`), colours from `SEV`. Stripe and label stay visible when comments are hidden; only the comment body is hidden. | reviews list |
| Under the line | `FindingComment`, when `show` is true. Matched by `RIGHT:<start_line>` against the rendered patch lines. | reviews list |
| End of file | `OutsideDiffFindings` for findings with no matching line, when `show` is true. | reviews list |

Because the indicators and the comments come from two queries, they can briefly disagree while one of them is refetching (plan §6).

## Refresh after Run review

In `page.tsx`, `onRunDone` of the Findings tab calls `refetchReviews()` and `qc.invalidateQueries({ queryKey: queryKeys.smartDiff(prId) })`, so group counters and file dots update without a reload. If a run finishes while the Findings tab is not mounted, `onRunDone` is not called; the plan notes the counters then refresh on the next mount after the global 30 s `staleTime` or on reload.

## Tests

`DiffViewer.test.tsx`, `FileCard.test.tsx`, `FindingComment.test.tsx`, `grouping.test.ts`, `findings.test.ts` (in `diff-viewer/`), `DiffTab.test.tsx`, and `client/src/lib/findings.test.ts`.
