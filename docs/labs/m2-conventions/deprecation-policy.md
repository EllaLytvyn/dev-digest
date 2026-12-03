---
name: deprecation-policy
description: "Require deprecating old API first: flag anything public that is removed silently instead of being marked deprecated with a replacement and an end date."
type: security
---

**Rule.** Old API is first marked as deprecated and removed only in a later release.

A good deprecation has three parts: a mark (`@deprecated` or a `Deprecation` header), the replacement, and the date or version of removal.

**Flag:**
- A public route, field or export that the PR deletes and that was never marked as deprecated.
- A deprecation without a replacement or without a removal date.
- A deprecated route that no longer works the old way.
- New code in the PR that calls something already deprecated.

Suggest the exact mark to add. If `breaking-change` already reported the same route, add the missing deprecation step to that finding instead of a second one.

**Do not flag:**
- Private code.
- Removal of something that was deprecated before and whose date has passed.
- API that was added and removed inside the same PR.

**Example.**

Bad, the old function just disappears:

```js
- export const addComment = (data) => axios.post('/blog/add-comment', data)
+ export const submitComment = (data) => axios.post('/comment/add', data)
```

Good, the old one stays for a while:

```js
+ export const submitComment = (data) => axios.post('/comment/add', data)
+ /** @deprecated use submitComment, removed in 3.0 */
+ export const addComment = submitComment
```
