# Business logic layers

Read this when a component mixes fetching, data reshaping and rules with rendering, or when
you are deciding where a rule or calculation should live.

Based on Juntao Qiu, "Modularizing React Applications with Established UI Patterns"
(martinfowler.com), and Johannes Kettmann, "Path to a Clean(er) React Architecture".

## Contents
1. The layers
2. Refactoring path (before → after)
3. Patterns worth knowing
4. When not to layer

---

## 1. The layers

```
View (components)        markup, props, event wiring
   ↓ uses
Presentation (hooks)     UI state, effects, orchestration — "a state machine behind a view"
   ↓ uses
Domain (plain TS)        entities, rules, calculations — no React, no fetch
   ↑ produced by
Data (API layer)         client, fetch functions, DTO → domain mapping
```

The key idea: "the React view is only one of the consumers of your non-view code." Domain
and data code should not import React, so they can be tested and reused anywhere.

## 2. Refactoring path

**Before** — everything in the component:

```tsx
function Payment({ amount }: { amount: number }) {
  const [methods, setMethods] = useState<RemoteMethod[]>([]);
  useEffect(() => {
    fetch("/api/payment-methods")
      .then((r) => r.json())
      .then((data: RemoteMethod[]) =>
        setMethods(data.map((m) => ({ provider: m.name, label: `Pay with ${m.name}` }))),
      );
  }, []);
  const total = countryCode === "JP" ? Math.floor(amount + 100) : Math.floor(amount + 1);
  // …render
}
```

Problems: fetch + reshape + rule + view in one place; the `countryCode` branch will be
copied wherever totals are shown (shotgun surgery); nothing is testable without rendering.

**After** — one step at a time, each is a safe commit:

1. **Extract the data layer.** `api/paymentMethods.ts` exports `fetchPaymentMethods()`,
   which calls the shared client and maps the DTO to a domain `PaymentMethod`. The DTO type
   is not exported beyond this file.
2. **Extract a hook.** `usePaymentMethods()` wraps the fetch (or a query library) and
   returns domain objects. The component now only renders.
3. **Extract domain logic.** `model.ts` holds `PaymentMethod` helpers and the
   rounding rule as plain functions.
4. **Replace scattered conditionals with one strategy.** A map or object per country
   (`{ JP: { roundUp: (a) => …, currency: "¥" }, … }`) replaces every `if (country === …)`.
5. **Inject the strategy** into the hook/component as a parameter with a default, so tests
   and new countries don't need code changes in the view.

**Resulting files:**

```
features/payment/
  api/paymentMethods.ts      # fetch + DTO → domain mapping (data)
  model.ts                   # PaymentMethod helpers, country strategies (domain)
  hooks/usePaymentMethods.ts # presentation
  hooks/useRoundUp.ts
  components/Payment.tsx     # view
  components/PaymentMethods.tsx
  model.test.ts              # domain tests without rendering
```

## 3. Patterns worth knowing

- **Strategy / lookup map** — replaces repeated branching on a domain value.
- **Gateway / anti-corruption layer** — the data layer translates the backend's shape so
  "our change to the PaymentMethod structure is limited to a single file."
- **DTO vs domain entity** (Kettmann) — the DTO describes the API; the entity describes what
  the UI needs. Map once, at the edge.
- **Shared API client** — one module owns base URL, headers, auth, error normalization;
  feature fetch functions call it.
- **Query hooks per feature** — with TanStack Query, keep query keys and hooks in the
  feature (one key factory per feature, not a global `queryKeys.ts`).

## 4. When not to layer

The article itself warns that this is "not a set-in-stone rule": "Keep things all together
nice and tidy for small and cohesive components, so you don't have to look in multiple
places." A form with one field or a static page does not need four layers. Extract a layer
when:

- the same rule or mapping appears in a second place;
- a component is hard to read because logic hides the markup;
- you want to unit-test a rule without rendering;
- the backend shape is likely to change or differs from what the UI needs.
