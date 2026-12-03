---
name: breaking-change
description: "Flag every removed, renamed or moved public route, parameter or exported function that existing callers still rely on."
type: security
---

**Rule.** A public contract may grow, but it must not lose or rename anything that callers already use. Public means: HTTP routes, their method, path, parameters and request body, and functions or types exported for other modules.

**Flag:**
- A deleted route, or a route whose method or path changed. A move to a new path counts: calls to the old path now get 404.
- A removed or renamed path, query or body parameter.
- A new required parameter, or an optional one that became required.
- A removed or renamed exported function that other modules import.

In each finding name the old contract, the new contract and who breaks. Suggest keeping the old one as an alias.

**Do not flag:**
- New routes, new optional parameters, new exports.
- Private code: helpers that are not exported, internal refactoring with the same contract.
- A removed export when the diff also updates every import of it.

**Example.**

Bad, callers of the old path get 404:

```js
- router.post('/comments', getComments)
+ router.get('/comment/blog/:blogId', getComments)
```

Good, the old path still works:

```js
  router.get('/comment/blog/:blogId', getComments)
+ router.post('/comments', deprecated('/comment/blog/:blogId'), getCommentsLegacy)
```
