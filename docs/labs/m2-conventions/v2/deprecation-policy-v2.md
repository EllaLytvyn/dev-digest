---
name: deprecation-policy-v2
description: "Flag public API that is removed without a deprecation step first, and name the exact mark, replacement and removal date to add."
type: security
---

**Rule.** Old API is first marked as deprecated and removed only in a later release. A good deprecation has three parts: a mark (`@deprecated` or a `Deprecation` header), the replacement, and the date or version of removal.

**How to check.** For every public route, field or export that the diff deletes, look at the deleted lines. Is there a deprecation mark on them? If not, it was removed silently.

**Flag:**
- A public route, field or export deleted without an earlier deprecation mark.
- A deprecation without a replacement or without a removal date.
- A deprecated route that no longer works the old way.
- New code in the PR that calls something already deprecated.

In the suggested fix write the exact code to add. If another skill already led to a finding about the same route, put the missing deprecation step into that finding and do not create a second one.

**Do not flag:**
- Private code.
- Removal of something whose announced removal date has passed.
- API that was added and removed inside the same PR.

**Example: bad.** The old function just disappears:

```js
- export const getCart = (id) => http.get(`/cart/${id}`)
+ export const fetchBasket = (id) => http.get(`/baskets/${id}`)
```

**Example: good.** The old name works for a while:

```js
+ export const fetchBasket = (id) => http.get(`/baskets/${id}`)
+ /** @deprecated use fetchBasket, will be removed in 3.0 */
+ export const getCart = fetchBasket
```
