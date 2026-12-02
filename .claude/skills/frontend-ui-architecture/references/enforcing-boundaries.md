# Enforcing boundaries with tooling

Read this when a project wants its import rules checked automatically, or when reviewing an
ESLint config for architecture rules. Only add lint rules if the user asks or the project
already uses this kind of tooling — a new lint config is a team decision.

## Contents
1. `import/no-restricted-paths` (folder zones)
2. `eslint-plugin-boundaries` (element types)
3. Cycles and barrels
4. FSD: Steiger

---

## 1. `import/no-restricted-paths`

From `eslint-plugin-import`. Zones say "files in `target` may not import from `from`".
bulletproof-react uses two groups of zones:

```js
// .eslintrc / eslint.config — rules section
"import/no-restricted-paths": ["error", {
  zones: [
    // no cross-feature imports: one zone per feature
    { target: "./src/features/auth", from: "./src/features", except: ["./auth"] },
    { target: "./src/features/comments", from: "./src/features", except: ["./comments"] },

    // unidirectional: shared → features → app
    { target: "./src/features", from: "./src/app" },
    {
      target: ["./src/components", "./src/hooks", "./src/lib", "./src/types", "./src/utils"],
      from: ["./src/features", "./src/app"],
    },
  ],
}]
```

Gotchas:
- The cross-feature zone needs **one entry per feature** — a new feature is unchecked until
  you add it.
- Path aliases (`@/…`) resolve only with `eslint-import-resolver-typescript` configured.

## 2. `eslint-plugin-boundaries`

Describes the project as typed "elements" (app, feature, shared…) by glob, then declares
which element types may import which. Scales better than per-feature zones because a new
feature folder matches the pattern automatically. It can also forbid packages per element
(e.g. `utils` may not import `react`). Recommended alongside `eslint-plugin-import`, not
instead of it.

## 3. Cycles and barrels

- `import/no-cycle` catches circular imports — most often introduced by `index.ts` barrels.
- Biome's `noBarrelFile` / `eslint-plugin-barrel-files` flag barrel files if the project
  decides to ban them.

## 4. FSD: Steiger

Projects that use Feature-Sliced Design can use **Steiger** (feature-sliced/steiger) to
check layer import rules and public-API usage.
