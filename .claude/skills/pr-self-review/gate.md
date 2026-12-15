# Gate — checks, severity, state, escape hatch

The logic that turns findings into a PASS / BLOCKED / INCOMPLETE verdict. Read with
[SKILL.md](SKILL.md) (procedure) and [routing.md](routing.md) (scope + skill map). The verdict
is computed by `scripts/checks.mjs record`, never by the model.

## 1. Deterministic gates (run before any LLM pass)

Cheapest, highest-signal, no tokens: `node scripts/checks.mjs checks`. Any failure or any
deterministic CRITICAL → **BLOCKED**, and the LLM passes are skipped.

**Rules over every changed file** (including the files the LLM never sees):

| Rule | Severity | Fires when |
|------|----------|------------|
| `SEC-SECRET-LITERAL` | critical | an added line holds an API key / token / private key (value masked in output) |
| `SEC-ENV-FILE` | critical | a `.env*` (not `.example`) or `secrets.json` is part of the change |
| `DNT-VENDOR-ONE-SIDED` | critical | one `@devdigest/shared` copy changed and the twin differs ([routing.md](routing.md) §4) |
| `DNT-VENDOR-COORDINATION` | major | both copies changed — needs coordination |
| `DNT-MIGRATION-EDITED` | critical | an existing migration edited or deleted |
| `DNT-MIGRATION-HANDWRITTEN` | critical | a new `.sql` migration without a drizzle-kit journal entry |
| `ONION-BASELINE-GROWN` | critical | `server/.dependency-cruiser-known-violations.json` has more entries than on the base |

**Tools per touched package:**

| Package | Gates (in order) |
|---------|------------------|
| `client` | `pnpm typecheck` → `pnpm lint` → `vitest run` |
| `server` | `pnpm typecheck` → `pnpm lint` → `depcruise --ignore-known` → `vitest run` (no `*.it.test.ts`) |
| `reviewer-core` | `npm run typecheck` → `vitest run` (also triggers the server gates: server type-checks its source) |
| `e2e` | `npm run typecheck` |
| `devdigest-mcp` | `npm run typecheck` → `vitest run` (also runs when `server/src/vendor/shared/` changes: it parses API responses with those contracts) |

## 2. Severity scale (normalize every skill onto this)

| Level | Means | Effect |
|-------|-------|--------|
| **critical** | On the closed catalog (§3) | **Blocks** (after verification) |
| **major** | Real bug or risk not on the catalog; perf / scaling / maintainability | Warn |
| **minor** | DX, style, tests that could be sharper | Warn, counted |

Map the source skills' own scales:
- `react-best-practices` CRITICAL → critical **only if on §3**, else major; HIGH → major; MEDIUM → minor.
- `security` HIGH confidence → critical if on §3, else major; MEDIUM → major; LOW → drop.
- `onion-architecture` / dependency-cruiser `error` → critical; `warn` → major.

## 3. Closed CRITICAL catalog (only these block)

**Both**
- A failed gate from §1: type error, lint error, failing unit test, new boundary violation, or a
  deterministic critical rule.

**Backend**
- Onion dependency-rule break: Drizzle / `db` in routes or services; an SDK outside `adapters/`;
  I/O in `reviewer-core` (outside `src/llm/`); another module's `repository` imported.
- Untrusted input crossing a boundary without validation; injection; fail-open auth.
- A multi-step write on a changed line that can leave data half-written (no transaction).
- An API shape the client and server disagree on.

**UI**
- Side effect during render; hooks-rule violation (conditional/looped hook, wrong deps causing
  a stale value or an infinite loop).
- Derived value stored in state and synced via `useEffect`.
- `components/` or `lib/` importing from `app/`.

## 4. Adversarial verification (no false-positive blocks)

Every reviewer critical that is not pre-existing goes to one `pr-self-review-verifier`
subagent: "Try to refute this finding against the actual code. Is it really on a changed line?
Does it really violate the rule? Default to REJECTED if unsure." CONFIRMED → blocks. REJECTED →
**downgraded to major and reported as downgraded**, never dropped silently. One bad block trains
the team to bypass the gate.

## 5. Suppression (acknowledged findings)

A reviewer skips a line that carries:

```ts
// pr-self-review-ignore: <reason>
```

The reason is required. `checks.mjs` lists every suppression with its reason in the report, so
they stay visible and auditable.

## 6. State, report, escape hatch

- `.pr-self-review.json` (repo root, gitignored): `verdict`, `mode` (full | quick), `diffHash`
  from `scripts/diff-hash.sh`, base, head, findings. The hook reads only this file; the hash
  comes from the same script, so any later edit invalidates a PASS.
- `.devdigest/self-review/<branch>/`: `scope.json`, per-bucket patches, `checks.json`,
  `findings.json`, `report.md`.
- `scripts/check-gate.sh` (PreToolUse hook on Bash) denies `git push` / `gh pr create|merge|ready`
  unless the last run was a full-mode PASS with a matching hash. Internal errors fail open.
- **Escape hatch:** `PR_SELF_REVIEW_OVERRIDE="reason" git push` (or export it). The reason is
  logged to `.devdigest/self-review/overrides.log`. Only the user sets it — never the agent.
