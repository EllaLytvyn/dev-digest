---
name: semver-discipline
description: "Flag breaking API changes that ship without a major version bump or a new API version."
type: security
---

**Rule.** A breaking change needs a major version. A new compatible feature needs a minor one. A fix needs a patch.

**Flag:**
- A breaking change when the PR leaves the package version or the API version (`/v1`) as it was.
- A major change described as a fix, a refactoring or a minor release.
- A breaking change with no note for callers in the changelog or the PR description.

Report it ONCE per PR, on the most important breaking line. List all breaking changes in that one finding and name the version you expect.

**Do not flag:**
- PRs with only compatible changes.
- Packages below `1.0.0`: suggest a minor bump, at most SUGGESTION.
- Private packages with no version and no API version, when the diff shows no outside callers.
- A removed route by itself. That is the `breaking-change` skill.

**Example.**

Bad, a route is gone but only the patch number grew:

```diff
- "version": "2.4.1"
+ "version": "2.4.2"
- router.delete('/users/:id', removeUser)
```

Good:

```diff
- "version": "2.4.1"
+ "version": "3.0.0"
```
