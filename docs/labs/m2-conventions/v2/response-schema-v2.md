**Rule.** An existing response keeps its fields, their types and their place. New optional fields are fine.

**How to check.** For every endpoint the diff touches, write down the fields of the old response and of the new one. Compare field by field. Then look at the client code in the diff: does it read the same fields the server sends, and does it send the fields the server reads?

**Flag:**
- A removed or renamed response field.
- A changed type: number to string, object to array, value to `null`.
- A field that was always present and now may be missing.
- A changed wrapper: an array became `{ items, total }`, or data moved one level deeper.
- A changed status code or error body for the same situation.
- A client and a server that use different field names.

Use CRITICAL when existing code reads the changed field, otherwise WARNING. In each finding show the old shape and the new shape.

**Do not flag:**
- New optional fields.
- The order of fields in JSON.
- A completely new endpoint, unless the client in the same PR uses it wrongly.

**Example: bad.** Code that reads `user.name` now gets `undefined`:

```js
- res.json({ id, name, age: 30 })
+ res.json({ id, fullName: name, age: '30' })
```

**Example: good.** Old fields stay, a new one is added:

```js
- res.json({ id, name, age: 30 })
+ res.json({ id, name, age: 30, fullName: name })
```
