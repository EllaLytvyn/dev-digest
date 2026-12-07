import type * as t from './schema.js';

/**
 * Seeded skill catalog (M2) and the Test Quality Reviewer's links.
 *
 * The four Test Quality skills mirror `docs/labs/m2-skills/*.md` and
 * `test/seed-skills.test.ts` fails when a copy drifts. The other six are the course's reference skills
 * (upstream `lesson-2-lab/skills` and `lesson-3-lab/intent-layer-start`), kept verbatim
 * (except the PEM header in secret-leakage-gate, which secret scanners take for a key) and linked
 * to no agent.
 */
export interface SeedSkill
  extends Pick<typeof t.skills.$inferInsert, 'name' | 'description' | 'body'> {
  type: (typeof t.skills.$inferSelect)['type'];
  source: 'manual' | 'imported_file';
  enabled: boolean;
  /** Message of the v1 snapshot. */
  versionMessage: string;
}

/** Linked to Test Quality Reviewer in this order (= order of blocks in the prompt). */
export const TEST_QUALITY_SKILLS = [
  'uncovered-branches',
  'edge-cases',
  'over-mocking',
  'flaky-tests',
] as const;

export const SEED_SKILLS: SeedSkill[] = [
  {
    name: 'uncovered-branches',
    description:
      'Flag new or changed branches (if/else, switch cases, early returns, catch blocks) in the diff that no test in the PR exercises.',
    type: 'rubric',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `**Rule.** Every branch that the PR adds or changes must be reached by at least one test in the PR. A branch counts as covered only if a test calls the code with input that takes that path AND asserts on its outcome (return value, thrown error, side effect).

**What counts as a branch:** each side of \`if\` / \`else\` / \`else if\`, each \`switch\` case including \`default\`, each early \`return\` or \`throw\` guard, each \`catch\` and \`finally\` block, each side of a ternary or \`??\` / \`||\` fallback that changes the result.

**Flag:**
- A new or changed branch with no test input that reaches it. Cite the branch line in the production file, not the test file.
- A \`throw\` / error path whose test only checks the success path.
- A branch reached by a test that asserts nothing about that branch's outcome.

In each finding, name the missing input and the expected outcome, e.g. "call with \`pct = 150\` and expect a \`RangeError\`".

**Do not flag:**
- Branches that existed before the PR and that the PR did not touch.
- Purely defensive branches that are unreachable through the public API (say so instead of demanding a test).
- Logging-only or metrics-only branches with no behavioural effect.
- The same uncovered branch twice — one finding per branch.

**Example.**

\`\`\`ts
// src/pricing/discount.ts (new)
if (pct > 100) {
  throw new RangeError('Discount cannot exceed 100%');
}
\`\`\`

\`\`\`ts
// src/pricing/discount.test.ts (new) — only test
expect(applyDiscount(1000, 20)).toBe(800);
\`\`\`

Finding (WARNING, cite the \`if (pct > 100)\` line): "The \`pct > 100\` throw path is never exercised. Add \`expect(() => applyDiscount(1000, 150)).toThrow(RangeError)\`."`,
  },
  {
    name: 'edge-cases',
    description:
      'Flag tested functions whose tests cover only the happy path: no empty, null, boundary (0, 1, max), invalid or error input.',
    type: 'rubric',
    // Imported skills start disabled: a person reads the body, then enables it (spec D3).
    source: 'imported_file',
    enabled: false,
    versionMessage: 'Imported from edge-cases.md',
    body: `**Rule.** When the PR changes a function AND its tests, the tests must include the edge inputs that apply to its parameters, not only one typical value.

**Edge inputs to check, per parameter type:**
- Collections and strings: empty (\`[]\`, \`''\`), exactly one element.
- Optional values: \`null\`, \`undefined\`, missing key.
- Numbers: \`0\`, \`1\`, the documented maximum, just above the maximum, negative, and non-finite (\`NaN\`, \`Infinity\`) when the type allows it.
- Invalid input: wrong format, or a value the docs say is rejected.
- Error paths: what the function throws or returns on failure (a test with \`toThrow\` or an error result).

**Flag:**
- A tested function whose tests use only typical inputs while its code has clear boundaries (a range check, an early return, a documented min/max).
- A documented limit (in a comment, JSDoc or error message) that no test checks on both sides.
- A function that silently accepts invalid input (e.g. a negative value) with no test pinning the intended behaviour.

Cite the function or its boundary check in the production file; list each missing input with its expected outcome.

**Do not flag:**
- Functions with no tests in this PR at all — that is a coverage gap, not an edge-case gap.
- Edge inputs the type system already makes impossible (e.g. \`null\` for a non-nullable parameter in strict TypeScript).
- Private helpers already covered through a tested public function.
- More than one finding per function: group all missing edges into one.

**Example.**

\`\`\`ts
/** @param pct discount in percent (0–100) */
export function applyDiscount(price: number, pct: number): number { … }

// only test
expect(applyDiscount(1000, 20)).toBe(800);
\`\`\`

Finding (SUGGESTION or WARNING, cite the \`applyDiscount\` signature line): "Only a typical 20% is tested. Add: \`pct = 0\` → \`1000\`; \`pct = 100\` → \`0\`; \`pct = 101\` → throws \`RangeError\`; \`pct = -10\` → decide and pin the behaviour (today it returns 1100)."`,
  },
  {
    name: 'over-mocking',
    description:
      "Flag tests that mock the unit under test or its pure collaborators, so the assertion only checks the mock's own return value.",
    type: 'convention',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `**Rule.** Mock only what is slow, non-deterministic or outside the process: network, database, filesystem, clock, randomness, third-party SDKs. The unit under test and its pure in-process collaborators (calculations, mappers, validators, formatters) must run for real.

**Flag:**
- A test that mocks, stubs or spies-and-replaces the very function or method it claims to test.
- A test whose assertion checks a value that the test itself configured on a mock (\`mockReturnValue(42)\` … \`expect(result).toBe(42)\`) with no real logic in between.
- A pure helper (no I/O) that is mocked, so the logic it contains is never exercised by any test in the PR.
- A test that only asserts a mock was called (\`toHaveBeenCalled\`) when the observable result of the call is available and unchecked.

Explain which real behaviour the mock hides and how to test it instead (call the real helper, assert on the returned value).

**Do not flag:**
- Mocks of HTTP clients, DB repositories, queues, timers, \`Date\`, \`Math.random\`, or SDK adapters.
- Spies that only observe (no replaced implementation) alongside a real assertion on the result.
- Contract tests whose stated purpose is to verify how a dependency is called.
- Test helpers and fixtures themselves.

**Example.**

\`\`\`ts
vi.mock('./discount', () => ({ applyDiscount: vi.fn(() => 800) }));

it('checkout total applies the discount', () => {
  expect(checkoutTotal(1000, 20)).toBe(800);
});
\`\`\`

Finding (WARNING, cite the \`vi.mock('./discount'…)\` line): "\`applyDiscount\` is a pure calculation, yet it is replaced by a mock returning 800, so the test only checks the mock's own value. Remove the mock and assert on the real result."`,
  },
  {
    name: 'flaky-tests',
    description:
      'Flag tests that depend on real time, randomness, network, test order or unawaited async work without control.',
    type: 'rubric',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `**Rule.** A test must give the same result on every run, on any machine, in any order. Every source of non-determinism must be controlled by the test: fake timers or an injected clock, a seeded or stubbed random source, a stubbed network, its own fresh state.

**Flag:**
- Real time: \`Date.now()\`, \`new Date()\`, timezone- or locale-dependent formatting, or real \`setTimeout\` / \`sleep\` used to "wait long enough".
- Randomness: \`Math.random()\`, \`crypto.randomUUID()\` or generated data used in an assertion without a fixed seed or stub.
- Real network or external services: HTTP calls, DNS, a live DB or API without a container or stub that the test owns.
- Order dependence: shared mutable state (module-level variables, singletons, DB rows) written by one test and read by another without reset in \`beforeEach\`.
- Async without control: a promise not awaited or returned, a \`forEach\` with an async callback, assertions that race a callback or event.

Name the source of non-determinism and the concrete fix (\`vi.useFakeTimers()\`, \`vi.setSystemTime(...)\`, inject the clock, \`await\` the call, reset state in \`beforeEach\`).

**Do not flag:**
- Time or randomness used only for a value that is never asserted (e.g. a log line).
- Integration tests that start and own their dependencies (testcontainers, an in-process server).
- Generous timeouts on otherwise deterministic tests.

**Example.**

\`\`\`ts
it('expires the coupon after 1 second', async () => {
  const coupon = createCoupon({ ttlMs: 1000 });
  await new Promise((r) => setTimeout(r, 1000));
  expect(coupon.isExpired()).toBe(true);
});
\`\`\`

Finding (WARNING, cite the \`setTimeout\` line): "The test waits on real time, exactly at the boundary, so it can pass or fail depending on scheduler delay. Use \`vi.useFakeTimers()\` and \`vi.advanceTimersByTime(1001)\`."`,
  },
  {
    name: 'pr-quality-rubric',
    description:
      'Structured rubric for evaluating overall PR quality — correctness, testing, docs.',
    type: 'rubric',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `# PR Quality Rubric

Evaluate the PR against these dimensions and flag any dimension that scores below threshold.

## Correctness (weight: 40%)
- Logic errors, off-by-one, wrong comparisons, operator precedence.
- Missing null/undefined guards at system boundaries.
- Race conditions in async code.

## Testing (weight: 30%)
- Changed code has corresponding tests.
- Tests exercise the failure path, not just the happy path.
- No mock-only tests that hide real failures.

## Documentation (weight: 15%)
- Public API surface has JSDoc or inline comments for non-obvious behavior.
- CHANGELOG / migration guide updated for breaking changes.

## Code clarity (weight: 15%)
- Variable and function names are unambiguous.
- Functions are at a single level of abstraction.
- Magic numbers are named constants.`,
  },
  {
    name: 'secret-leakage-gate',
    description:
      'Detect hardcoded secrets, API keys, and credentials committed to source.',
    type: 'security',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `# Secret Leakage Gate

Scan every changed file for hardcoded credentials.

## Patterns to flag as CRITICAL
- String literals matching: sk_live_, sk_test_, AKIA, ghp_, ghs_, xoxb-, xoxp-
- Assignments like password = "...", secret = "...", api_key = "..."
- Base64-encoded blobs of 20+ chars in string literals
- PEM headers (a "BEGIN PRIVATE KEY" line)

## Patterns to flag as WARNING
- Hard-coded localhost URLs with embedded credentials
- .env files accidentally staged

## Exception
Test fixtures with clearly fake keys (e.g. test_key_abc123) are INFO only.`,
  },
  {
    name: 'lethal-trifecta',
    description:
      'Flags the deadly combo: deserialization + privilege escalation + command execution.',
    type: 'security',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `# Lethal Trifecta Gate

Flag any code path that combines all three:
1. Deserialization of untrusted input (JSON.parse, eval, vm.runInNewContext)
2. Privilege escalation (sudo, setuid, os.exec with elevated context)
3. Dynamic command construction from that input

## Severity
CRITICAL when all three are present in a traceable data flow.
WARNING when two are present and the third is plausible.

## Examples of CRITICAL
- JSON.parse(userInput) fed into exec()
- YAML.load(req.body) with constructor gadget in scope`,
  },
  {
    name: 'phantom-api-gate',
    description:
      'Detect undocumented or phantom API calls introduced in the diff.',
    type: 'security',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `# Security: Phantom API Gate

**Rule:** Every external HTTP call must be intentional, documented, and scoped.

Flag as WARNING or CRITICAL if the diff:
- Introduces a \`fetch()\`, \`axios()\`, \`http.get()\`, or similar call to a URL not previously present
- Passes user-controlled data as part of the URL or request body to an external endpoint
- Adds a new outbound endpoint not listed in the API contract or architecture docs
- Calls an internal service endpoint that bypasses authentication middleware

**Ask:** Is this call documented? Is the destination URL allowlisted? Does it leak internal data?`,
  },
  {
    name: 'no-then-chains',
    description:
      'Flag .then()/.catch() chains; prefer async/await for readability.',
    type: 'convention',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `# No Promise.then() Chains

Flag any .then()/.catch() chain that can be replaced by async/await.

## Rule
- WARN on .then() chains longer than 1 hop.
- WARN on .catch() handlers that suppress errors without logging.
- CRITICAL on .then() inside a .then() (nested promise chains).

## Good
\`\`\`ts
const data = await fetchUser(id);
const enriched = await enrich(data);
\`\`\`

## Bad
\`\`\`ts
fetchUser(id).then(data => enrich(data)).then(enriched => save(enriched));
\`\`\``,
  },
  {
    name: 'test-coverage-nudge',
    description:
      'Nudge reviewers to flag changed code without corresponding test changes.',
    type: 'rubric',
    source: 'manual',
    enabled: true,
    versionMessage: 'Initial version',
    body: `# Test Coverage Nudge

For every non-trivial source file changed in the PR, verify a corresponding test file was also touched.

## Rule
- WARN when a src/ file is changed but no test/ or *.test.* file was touched.
- INFO when the changed code is configuration-only (no logic branches).
- Exempt: migrations, generated files, type-only changes.`,
  },
];
