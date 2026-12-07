# Скіл `over-mocking` — джерело для копіювання

Створюється вручну: **Skills → Add Skill → Create skill**. Скопіюй поля нижче у форму Config.

| Поле | Значення |
|---|---|
| Name | `over-mocking` |
| Type | `convention` |
| Description | `Flag tests that mock the unit under test or its pure collaborators, so the assertion only checks the mock's own return value.` |

**Skill body** — усе між зовнішніми лапками (без самих лапок):

````markdown
**Rule.** Mock only what is slow, non-deterministic or outside the process: network, database, filesystem, clock, randomness, third-party SDKs. The unit under test and its pure in-process collaborators (calculations, mappers, validators, formatters) must run for real.

**Flag:**
- A test that mocks, stubs or spies-and-replaces the very function or method it claims to test.
- A test whose assertion checks a value that the test itself configured on a mock (`mockReturnValue(42)` … `expect(result).toBe(42)`) with no real logic in between.
- A pure helper (no I/O) that is mocked, so the logic it contains is never exercised by any test in the PR.
- A test that only asserts a mock was called (`toHaveBeenCalled`) when the observable result of the call is available and unchecked.

Explain which real behaviour the mock hides and how to test it instead (call the real helper, assert on the returned value).

**Do not flag:**
- Mocks of HTTP clients, DB repositories, queues, timers, `Date`, `Math.random`, or SDK adapters.
- Spies that only observe (no replaced implementation) alongside a real assertion on the result.
- Contract tests whose stated purpose is to verify how a dependency is called.
- Test helpers and fixtures themselves.

**Example.**

```ts
vi.mock('./discount', () => ({ applyDiscount: vi.fn(() => 800) }));

it('checkout total applies the discount', () => {
  expect(checkoutTotal(1000, 20)).toBe(800);
});
```

Finding (WARNING, cite the `vi.mock('./discount'…)` line): "`applyDiscount` is a pure calculation, yet it is replaced by a mock returning 800, so the test only checks the mock's own value. Remove the mock and assert on the real result."
````
