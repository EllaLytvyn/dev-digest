# Скіл `flaky-tests` — джерело для копіювання

Створюється вручну: **Skills → Add Skill → Create skill**. Скопіюй поля нижче у форму Config.

| Поле | Значення |
|---|---|
| Name | `flaky-tests` |
| Type | `rubric` |
| Description | `Flag tests that depend on real time, randomness, network, test order or unawaited async work without control.` |

**Skill body** — усе між зовнішніми лапками (без самих лапок):

````markdown
**Rule.** A test must give the same result on every run, on any machine, in any order. Every source of non-determinism must be controlled by the test: fake timers or an injected clock, a seeded or stubbed random source, a stubbed network, its own fresh state.

**Flag:**
- Real time: `Date.now()`, `new Date()`, timezone- or locale-dependent formatting, or real `setTimeout` / `sleep` used to "wait long enough".
- Randomness: `Math.random()`, `crypto.randomUUID()` or generated data used in an assertion without a fixed seed or stub.
- Real network or external services: HTTP calls, DNS, a live DB or API without a container or stub that the test owns.
- Order dependence: shared mutable state (module-level variables, singletons, DB rows) written by one test and read by another without reset in `beforeEach`.
- Async without control: a promise not awaited or returned, a `forEach` with an async callback, assertions that race a callback or event.

Name the source of non-determinism and the concrete fix (`vi.useFakeTimers()`, `vi.setSystemTime(...)`, inject the clock, `await` the call, reset state in `beforeEach`).

**Do not flag:**
- Time or randomness used only for a value that is never asserted (e.g. a log line).
- Integration tests that start and own their dependencies (testcontainers, an in-process server).
- Generous timeouts on otherwise deterministic tests.

**Example.**

```ts
it('expires the coupon after 1 second', async () => {
  const coupon = createCoupon({ ttlMs: 1000 });
  await new Promise((r) => setTimeout(r, 1000));
  expect(coupon.isExpired()).toBe(true);
});
```

Finding (WARNING, cite the `setTimeout` line): "The test waits on real time, exactly at the boundary, so it can pass or fail depending on scheduler delay. Use `vi.useFakeTimers()` and `vi.advanceTimersByTime(1001)`."
````
