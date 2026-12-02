// ESLint flat config for @devdigest/web.
// Scope: React hooks correctness, Next.js rules and the import direction from
// skill `frontend-ui-architecture` (shared → app is forbidden). Style is not
// linted here. Rules that the current code does not yet satisfy start as "warn"
// and are tightened once the warnings are gone.
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [".next/**", "node_modules/**", "src/vendor/**", "next-env.d.ts"],
  },
  {
    // Registered without `files` so `next build` detects the Next.js plugin.
    plugins: { "@next/next": nextPlugin },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
    plugins: {
      "react-hooks": reactHooks,
      "@typescript-eslint": tseslint.plugin,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    // Shared code (components/, lib/) must never depend on a route (app/).
    files: ["src/components/**/*.{ts,tsx}", "src/lib/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/app/*", "**/app/*"],
              message:
                "Shared code must not import from a route. Move the code to lib/ or components/ (skill frontend-ui-architecture).",
            },
          ],
        },
      ],
    },
  },
);
