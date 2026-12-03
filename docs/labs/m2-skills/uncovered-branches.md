# Скіл `uncovered-branches` — джерело для копіювання

Створюється вручну: **Skills → Add Skill → Create skill**. Скопіюй поля нижче у форму Config.

| Поле | Значення |
|---|---|
| Name | `uncovered-branches` |
| Type | `rubric` |
| Description | `Flag new or changed branches (if/else, switch cases, early returns, catch blocks) in the diff that no test in the PR exercises.` |

**Skill body** — усе між зовнішніми лапками (без самих лапок):

````markdown
**Rule.** Every branch that the PR adds or changes must be reached by at least one test in the PR. A branch counts as covered only if a test calls the code with input that takes that path AND asserts on its outcome (return value, thrown error, side effect).

**What counts as a branch:** each side of `if` / `else` / `else if`, each `switch` case including `default`, each early `return` or `throw` guard, each `catch` and `finally` block, each side of a ternary or `??` / `||` fallback that changes the result.

**Flag:**
- A new or changed branch with no test input that reaches it. Cite the branch line in the production file, not the test file.
- A `throw` / error path whose test only checks the success path.
- A branch reached by a test that asserts nothing about that branch's outcome.

In each finding, name the missing input and the expected outcome, e.g. "call with `pct = 150` and expect a `RangeError`".

**Do not flag:**
- Branches that existed before the PR and that the PR did not touch.
- Purely defensive branches that are unreachable through the public API (say so instead of demanding a test).
- Logging-only or metrics-only branches with no behavioural effect.
- The same uncovered branch twice — one finding per branch.

**Example.**

```ts
// src/pricing/discount.ts (new)
if (pct > 100) {
  throw new RangeError('Discount cannot exceed 100%');
}
```

```ts
// src/pricing/discount.test.ts (new) — only test
expect(applyDiscount(1000, 20)).toBe(800);
```

Finding (WARNING, cite the `if (pct > 100)` line): "The `pct > 100` throw path is never exercised. Add `expect(() => applyDiscount(1000, 150)).toThrow(RangeError)`."
````
