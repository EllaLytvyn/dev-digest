**Rule.** A breaking API change needs a major version (`1.4.0` to `2.0.0`) or a new API version (`/v2`). A new compatible feature needs a minor version. A fix needs a patch.

**How to check.** First decide whether the PR breaks any public route, field or export. If it does, look in the diff for a version change in `package.json`, a new `/vN` path or a changelog entry.

**Flag:**
- A breaking change when the diff changes neither the package version nor the API version.
- A breaking change described as a fix, a refactoring or a minor feature.

Report it ONCE per PR as a separate finding, WARNING, on the first breaking line in the diff. List all breaking changes in it and name the version step you expect.

**Do not flag:**
- PRs with only compatible changes.
- Version numbers below `1.0.0`: at most SUGGESTION.
- The broken route itself. That belongs to `breaking-change-v2`.

**Example: bad.** A route is gone, but only the patch number grew:

```diff
- "version": "2.4.1"
+ "version": "2.4.2"
- router.get('/invoices/:id', getInvoice)
```

**Example: good.** The major number grew:

```diff
- "version": "2.4.1"
+ "version": "3.0.0"
- router.get('/invoices/:id', getInvoice)
```
