# Severity rubric and review checklist

Every finding has exactly one of four severities. **Only `critical` blocks the PR**, so a
critical has to earn its place.

| Severity | Means | Blocks |
|---|---|---|
| **critical** | Breaks production, data integrity, security or an *enforced* project rule (onion boundaries, contracts, do-not-touch zones), and you can name the concrete failure | **yes** |
| **major** | A likely bug, a leak or a costly rework later; a clear deviation from a skill rule with a real consequence | no, but listed in the PR body |
| **minor** | Maintainability, structure or naming, per a skill rule | no |
| **nit** | Taste. Report it only if the skill states it explicitly | no |

## Rules for raising a critical

1. **Our labels are not the skills' labels.** `react-best-practices`, `zod` and `security` tag
   their own sections "CRITICAL" or "HIGH". Those tags rank the rules inside the skill and do
   **not** map to our `critical`. Use the table below. The only direct mapping is from
   `security`'s own Severity Classification: its CRITICAL and HIGH become our critical, MEDIUM
   becomes major and LOW becomes minor.
2. **Show the evidence.** A critical needs three things:
   - the exact code line(s) quoted from the diff;
   - a concrete failure scenario ("two parallel PATCH requests compute the same
     `nextVersion` → duplicate snapshot");
   - a rule ID from this file.

   If any of the three is missing, the finding is at most major.
3. **Report only on changed lines.** Findings must sit on or near added or changed lines, or
   be caused by them (for example, a changed signature breaks an untouched caller). Problems
   you notice in untouched code go in with `"preExisting": true` and never block.
4. **Never block on structure or taste.** `frontend-ui-architecture`, `react-testing-library`
   and naming or placement rules never yield critical.
5. **Local conventions win.** A package's `AGENTS.md` or `INSIGHTS.md` overrides a generic
   skill rule. If the project deliberately does X, X is not a finding.

## Checklist per skill

The IDs are stable. Use them in `rule`. For a skill rule not listed here, set `rule` to
`<SKILL-PREFIX>-OTHER` and pick the severity from the table at the top.

### onion-architecture (`ONION-`), backend layering
| ID | Severity | Rule |
|---|---|---|
| ONION-01 | critical | Presentation layer (`routes.ts`, `app.ts`, `_shared/`) imports `drizzle-orm` or `db/`, or uses `app.container.db` |
| ONION-02 | critical | SDK (octokit, openai, `@anthropic-ai/sdk`, simple-git, ripgrep, ast-grep, tiktoken) imported outside `adapters/`. Exceptions: `reviewer-core/src/llm/`, graphology in repo-intel `pipeline/` |
| ONION-03 | critical | Domain core (`vendor/shared`, `reviewer-core/src`) imports `modules/`, `adapters/`, `platform/`, `db/`, or `fs`, `child_process`, `http` |
| ONION-04 | critical | Concrete adapter constructed outside `platform/container.ts` or tests |
| ONION-05 | critical | Service imports Fastify types, or calls `reply`/`reply.code()` |
| ONION-06 | critical | Module imports another module's `repository` or `routes` instead of going through the container |
| ONION-10 | major | New service constructor takes the whole `Container` (service locator) |
| ONION-11 | major | Same loop or sync logic in two drivers (two routes, or a route and a job) |
| ONION-12 | major | Business rule or `if` on domain state inside a route handler; manual `.parse(req.body)` |
| ONION-13 | major | Transaction opened in a route instead of a repository method |
| ONION-20 | minor | Over-building: an interface with a single implementation, an entity class over a Zod type, a use-case class per endpoint |

### drizzle-orm-patterns (`DRZ-`)
| ID | Severity | Rule |
|---|---|---|
| DRZ-01 | critical | Several writes that must succeed together, or a read-then-write of a counter or version, without `db.transaction` |
| DRZ-02 | critical | A query over workspace-owned data not scoped by `workspaceId` |
| DRZ-03 | critical | `sql.raw(...)` or string-built SQL containing request or PR data |
| DRZ-10 | major | Query inside a loop (N+1) where a single `inArray`/join works |
| DRZ-11 | major | Update or delete whose affected-row count is ignored when 0 rows means "not found" |
| DRZ-20 | minor | Other `drizzle-orm-patterns` best-practice deviations |

### postgresql-table-design (`PG-`)
| ID | Severity | Rule |
|---|---|---|
| PG-01 | critical | Destructive migration (drop table or column, narrowing type change) without a data plan |
| PG-02 | critical | `NOT NULL` column added to an existing table without a default or backfill |
| PG-10 | major | Money or cost as float/double instead of `numeric` (server INSIGHTS: cost is `numeric`) |
| PG-11 | major | Foreign key or hot filter column without an index; `timestamp` without time zone |
| PG-20 | minor | Other table-design deviations (naming, `varchar(n)` vs `text`, …) |

### fastify-best-practices (`FST-`)
| ID | Severity | Rule |
|---|---|---|
| FST-01 | critical | Weakens the API's protection: removes or bypasses the local-only Host/Origin guard, helmet, the CORS allowlist, `bodyLimit` or rate limiting; binds to `0.0.0.0` |
| FST-10 | major | Route that takes body, params or query without a shared Zod schema |
| FST-11 | major | Handler both `return`s a value and calls `reply.send`; async handler with an unawaited promise |
| FST-12 | major | Error response leaks a stack trace, SQL or internal paths |
| FST-20 | minor | Other Fastify best practices (plugin encapsulation, hooks, logging) |

### security (`SEC-`)
Untrusted input here means request data **and PR content**: diffs, titles, comments and file
paths from the repo.
| ID | Severity | Rule |
|---|---|---|
| SEC-01 | critical | Injection: shell command built from strings or `shell: true` with untrusted data; path from untrusted input used in fs without confinement to the clone root (path traversal) |
| SEC-02 | critical | Secret logged, returned by the API, sent to the client, stored in plain text in the DB or repo, or read outside `SecretsProvider` |
| SEC-03 | critical | LLM output executed, rendered as raw HTML, or given tool or file access without scoping |
| SEC-04 | critical | XSS: `dangerouslySetInnerHTML`/`innerHTML` with non-constant data; markdown rendered with raw HTML enabled on untrusted text |
| SEC-05 | critical | SSRF: server fetches a URL taken from input without an allowlist |
| SEC-10 | major | Regression in prompt-injection hardening (untrusted PR text no longer delimited or marked as data) |
| SEC-11 | major | Missing input length or shape limits on a new endpoint; overly verbose errors |
| SEC-20 | minor | Defense-in-depth gaps (security skill LOW) |

### react-best-practices (`RCT-`)
| ID | Severity | Rule |
|---|---|---|
| RCT-01 | critical | Rules of Hooks broken: conditional or looped hook call, hook called outside a component or custom hook |
| RCT-02 | critical | Render loop: `setState` during render, or an effect that updates its own dependency unconditionally |
| RCT-10 | major | Unstable or index `key` on a list that reorders or filters stateful items |
| RCT-11 | major | Derived state copied into `useState` and synced with `useEffect` |
| RCT-12 | major | Subscription, timer, EventSource or SSE without effect cleanup |
| RCT-13 | major | Interactive non-button element without role or keyboard handling (a11y) |
| RCT-20 | minor | Other skill rules (memoization, inline creation, component design) |

### next-best-practices (`NXT-`)
| ID | Severity | Rule |
|---|---|---|
| NXT-01 | critical | Server-only code or a non-`NEXT_PUBLIC_` `process.env` read inside a `'use client'` module graph |
| NXT-02 | critical | Hooks or browser APIs (`useState`, `window`, `localStorage`) in a Server Component without `'use client'` |
| NXT-03 | critical | Non-serializable props (functions, class instances) passed from a Server to a Client Component |
| NXT-10 | major | `'use client'` placed higher than needed (a whole page or layout) |
| NXT-11 | major | New route segment with async data and no `loading`/`error` handling where siblings have it |
| NXT-20 | minor | Other Next.js conventions (metadata, image, font, file conventions) |

### frontend-ui-architecture (`FUA-`), never critical
| ID | Severity | Rule |
|---|---|---|
| FUA-10 | major | Shared code (`components/`, `lib/`) imports from a route (`app/**`) or a feature; cross-feature import |
| FUA-11 | major | `fetch` called outside `client/src/lib/api.ts` |
| FUA-12 | major | The same domain branching or business rule repeated in two or more components |
| FUA-20 | minor | Placement or colocation: a helper, constant or type far from its only consumer; premature promotion to shared; layer-level barrel `index.ts` |
| FUA-21 | minor | Component doing several jobs that should be split (hook, helpers, sub-components) |

### react-testing-library (`RTL-`), never critical
| ID | Severity | Rule |
|---|---|---|
| RTL-10 | major | Test that cannot fail: no assertion, an assertion in an unawaited callback, or an assertion on a mock it just set |
| RTL-20 | minor | `getByTestId` or DOM-structure queries where a role or text query works; `fireEvent` where `userEvent` fits; large snapshots |

### zod (`ZOD-`)
| ID | Severity | Rule |
|---|---|---|
| ZOD-01 | critical | Breaking change in a shared contract (field removed or renamed, newly required, enum value removed) whose consumers are not updated in this diff |
| ZOD-10 | major | `z.any()`, `.passthrough()` or no schema on external input (HTTP, LLM output, GitHub payloads) |
| ZOD-11 | major | `.parse` on untrusted data at a point where a throw becomes a 500 instead of a 400 |
| ZOD-20 | minor | Hand-written type duplicating `z.infer`; other zod skill rules |

### typescript-expert (`TS-`)
| ID | Severity | Rule |
|---|---|---|
| TS-10 | major | `as any`, `as unknown as T` or `@ts-ignore`/`@ts-expect-error` hiding a real type mismatch at a data boundary. **Critical** only if you can show the actual wrong field or shape it hides |
| TS-11 | major | Relative ESM import without the `.js` extension in `server/` or `reviewer-core/` (tsc with Bundler resolution accepts it; `node dist/` fails) |
| TS-12 | critical | `import.meta.url` compared to `` `file://${argv[1]}` `` (the project path has spaces: the entrypoint silently never runs; use `pathToFileURL(argv[1]).href`) |
| TS-20 | minor | Other typing improvements |

### @contract-check (`CON-`), cross-package, see `contract-check.md`
| ID | Severity | Rule |
|---|---|---|
| CON-01 | critical | Server request or response shape changed and a client consumer reads the old shape, or the reverse |
| CON-02 | critical | Route path or method changed while `client/src/lib/api.ts` still calls the old one |
| CON-10 | major | New server field never surfaced or typed on the client where the feature needs it |

### INSIGHTS (`INS:`)
A violation of a documented lesson in the package's `INSIGHTS.md`. Set `rule` to
`INS:<entry title>` and set severity by consequence. Known examples:
- writing `0` instead of `NULL` for an unknown cost (the UI shows a fake "$0.00") → major;
- regenerating the dependency-cruiser baseline to hide a violation → critical;
- review logic that assumes runs go through JobRunner → major.

## Deterministic rule IDs (set by scripts, not by reviewers)
`SEC-SECRET-LITERAL`, `SEC-ENV-FILE`, `DNT-VENDOR-ONE-SIDED`, `DNT-VENDOR-COORDINATION`,
`DNT-MIGRATION-EDITED`, `DNT-MIGRATION-HANDWRITTEN`, `ONION-BASELINE-GROWN`, `ONION-BOY-SCOUT`,
`ONION-DEPCRUISE:<rule>`, `TS-TYPECHECK`, `TEST-FAILING`, `TEST-MISSING`.
Reviewers must not duplicate these. Assume the scripts already report them.
