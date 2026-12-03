---
name: response-schema
description: "Flag any change to the shape of an existing response: removed or renamed fields, changed types, a required field that became optional."
type: security
---

**Rule.** An existing response keeps its fields, their types and their place. New optional fields are fine.

**Flag:**
- A removed or renamed response field.
- A changed type: number to string, object to array, value to `null`.
- A field that was always present and now may be missing.
- A changed wrapper: an array became `{ items, total }`, or data moved one level deeper.
- A changed status code or error body for the same situation.
- A client that reads a field the server no longer sends, or sends a field the server does not read.

In each finding show the old shape, the new shape and the code that reads it.

**Do not flag:**
- New optional fields.
- Responses of routes that are new in this PR, unless the client in the same PR reads them wrongly.
- A changed order of fields in JSON.

**Example.**

Bad, `res.data.comments.map` now fails:

```js
- res.json({ success: true, comments })
+ res.json({ success: true, data: { items: comments, total } })
```

Good, the old field stays:

```js
+ res.json({ success: true, comments, pagination: { total, page } })
```
