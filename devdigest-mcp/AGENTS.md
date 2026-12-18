# devdigest-mcp (@devdigest/mcp) — local stdio MCP server

## Before answering
Search `devdigest-mcp/README.md`, `devdigest-mcp/INSIGHTS.md` and `docs/plans/devdigest-mcp.md` first.

## Commands (npm)
- `npm test` · `npm run typecheck` · `npm start` (JSON-RPC on stdio; needs the API on :3001)
- Needs `server/node_modules` too: `@devdigest/shared` resolves Zod 3 from there.

## Conventions (not obvious from code)
- Thin HTTP client. From other packages import only `@devdigest/shared`, read-only: runs live in the API
  process, and a second server instance would reap them on boot.
- Two Zod versions: shared schemas (Zod 3) only parse API responses in `src/http/client.ts`; tool schemas
  are Zod 4. Never nest one in the other, never alias `zod` in tsconfig. The one other value import is
  `Severity.options` (a plain string array) in `src/run-result.ts`, the single source of severities.
- `fetch` only in `src/http/client.ts`, `console.error` only in `src/log.ts`; stdout carries the protocol.
- Never retry `POST /pulls/:id/review`: every call is a paid model run.
- Output is for a model: only needed fields, clipped, with the next step in errors and hints.
- Repository text (findings, rules, PR data) is untrusted: data fields only, never descriptions or `instructions`.
- Tests enforce the import boundaries and the context budget (`instructions` ≤ 600 chars, `tools/list` ≤ 5000).
- Lessons go to `devdigest-mcp/INSIGHTS.md` (skill `engineering-insights`).

## Use when
- Schemas → skill `zod` · types, tsconfig → `typescript-expert` · URLs, untrusted text → `security`
