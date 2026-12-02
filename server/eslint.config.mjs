// ESLint flat config for @devdigest/api.
// Layering is enforced by dependency-cruiser (.dependency-cruiser.cjs); this
// config only adds type-aware correctness rules that tsc does not catch.
// A promise that is neither awaited nor handled must be marked deliberately
// with `void` — an unmarked one is usually a lost error or a race.
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "src/vendor/**", "src/db/migrations/**"] },
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: false }],
    },
  },
);
