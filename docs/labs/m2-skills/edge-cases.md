---
name: edge-cases
description: "Flag tested functions whose tests cover only the happy path: no empty, null, boundary (0, 1, max), invalid or error input."
type: rubric
---

**Rule.** When the PR changes a function AND its tests, the tests must include the edge inputs that apply to its parameters, not only one typical value.

**Edge inputs to check, per parameter type:**
- Collections and strings: empty (`[]`, `''`), exactly one element.
- Optional values: `null`, `undefined`, missing key.
- Numbers: `0`, `1`, the documented maximum, just above the maximum, negative, and non-finite (`NaN`, `Infinity`) when the type allows it.
- Invalid input: wrong format, or a value the docs say is rejected.
- Error paths: what the function throws or returns on failure (a test with `toThrow` or an error result).

**Flag:**
- A tested function whose tests use only typical inputs while its code has clear boundaries (a range check, an early return, a documented min/max).
- A documented limit (in a comment, JSDoc or error message) that no test checks on both sides.
- A function that silently accepts invalid input (e.g. a negative value) with no test pinning the intended behaviour.

Cite the function or its boundary check in the production file; list each missing input with its expected outcome.

**Do not flag:**
- Functions with no tests in this PR at all — that is a coverage gap, not an edge-case gap.
- Edge inputs the type system already makes impossible (e.g. `null` for a non-nullable parameter in strict TypeScript).
- Private helpers already covered through a tested public function.
- More than one finding per function: group all missing edges into one.

**Example.**

```ts
/** @param pct discount in percent (0–100) */
export function applyDiscount(price: number, pct: number): number { … }

// only test
expect(applyDiscount(1000, 20)).toBe(800);
```

Finding (SUGGESTION or WARNING, cite the `applyDiscount` signature line): "Only a typical 20% is tested. Add: `pct = 0` → `1000`; `pct = 100` → `0`; `pct = 101` → throws `RangeError`; `pct = -10` → decide and pin the behaviour (today it returns 1100)."
