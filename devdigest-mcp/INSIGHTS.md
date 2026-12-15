# devdigest-mcp — insights
Append-only · written by skill `engineering-insights` · a DRAFT under human review (monthly prune, git history).
Entry: `### YYYY-MM-DD · title` → do X instead of Y — why · evidence: path + symbol. Max 2 sentences.

## What Works
<!-- approaches and solutions that proved effective -->

### 2026-12-15 · Live-check the tools without Claude Code by spawning the `.mcp.json` command
Read `mcpServers.devdigest` from `.mcp.json`, start it with `StdioClientTransport` (env + `CLAUDE_PROJECT_DIR` = repo root) and call the read tools against the running API — free, and it works before anyone approves the server. A script outside the package must import the SDK by absolute file URL (`devdigest-mcp/node_modules/@modelcontextprotocol/client/dist/index.mjs`, `stdio.mjs`), since bare imports don't resolve there. Evidence: same spawn as `test/stdio.test.ts` (`entry`, `childEnv`).

## What Doesn't Work

### 2026-12-15 · Review agents can't run this package's acceptance commands
Run `npm ls …`, `node -e "import(…)"`, `node .claude/skills/pr-self-review/scripts/checks.mjs scope` and `bash -n scripts/dev.sh` in the main session: agent-guard lets `plan-verifier` run only `npm test` / `npm run typecheck`, and `architecture-reviewer` no npm at all, so those rows come back cannot-verify. Evidence: "command not in this agent's allowlist" (`.claude/agents/hooks/agent-guard.mjs`, `POLICIES`).
<!-- dead ends and antipatterns — the most valuable section -->

## Codebase Patterns
<!-- non-default conventions, architecture decisions + their reason -->

## Tool & Library Notes
<!-- dependency quirks -->

### 2026-12-15 · vitest alias gives shared files Zod 3 (A7 confirmed)
With only the `@devdigest/shared` alias, shared schemas resolve Zod 3 from `server/node_modules` under vitest too; a test can tell by `_def.typeName` (Zod 3) vs `_zod` (Zod 4). Evidence: `test/client.test.ts` ("resolves Zod 3 for the shared schemas").

### 2026-12-15 · SDK v2.5 adds the text block itself (A1 confirmed)
A tool with an `outputSchema` may return only `{ structuredContent }`; the server adds a text block with the same JSON, and `isError` results skip schema validation. `toolOk` still passes the JSON explicitly so untyped tools behave the same. Evidence: `test/run-result.test.ts` ("results over MCP"), `ToolResultWithStructuredContent` in `@modelcontextprotocol/server` types.

### 2026-12-15 · implementer-guard blocks the whole command on `npx`
A Bash call containing `npx` is rejected entirely, including heredocs written in the same call; use `npm test` / `npm run typecheck`. Evidence: guard message "npx may download packages".

### 2026-12-15 · SDK v2 handler abort signal is `ctx.mcpReq.signal`; count waits instead of reading the clock
The tool callback's second argument is a `ServerContext` whose `ctx.mcpReq.signal` fires when the client cancels. Poll loops that sum their own sleep steps stay deterministic under vitest fake timers (which also mock `Date`). Evidence: `registerRunAgentOnPr` in `src/tools/run-agent-on-pr.ts`, test "client abort stops the polling".

### 2026-12-15 · stdio test: `Client({ versionNegotiation: { mode } })` covers auto and legacy; the guard also blocks `npm ci` in a heredoc
`StdioClientTransport` plus `new Client(info, { versionNegotiation: { mode: 'auto' | 'legacy' } })` exercises both eras against the real `.mcp.json` command; `auto` spawns a short-lived probe process first (~3 s cold). Write files containing `npm ci` with the Write tool, since a Bash call mentioning it is rejected. Evidence: `test/stdio.test.ts`.

### 2026-12-15 · A project `.mcp.json` server stays "Pending approval" until a person approves it
`claude mcp list` shows `devdigest: … ⏸ Pending approval` and no agent can approve it: the user opens `claude` in the repo root and accepts the server once. Evidence: `claude mcp list` output on a fresh `.mcp.json`.

### 2026-12-15 · MCP Inspector 2.13 works with SDK v2 — use its CLI mode for a headless check (A8 confirmed)
`npx -y @modelcontextprotocol/inspector --cli node_modules/.bin/tsx src/index.ts --method tools/list` (or `--method tools/call --tool-name get_conventions --tool-arg repo=quick-blog`) prints JSON without opening a browser; `npm run inspect` opens the web UI. Evidence: run from `devdigest-mcp/`, Inspector `--version` 2.13.0.

### 2026-12-15 · Use `orNull()` for nullable output fields, not `.nullable()` — Zod 4.6 folds it into a `type` array
`z.string().nullable()` and a plain `z.union([z.string(), z.null()])` both become `type: ["string","null"]`, which the Inspector flags as non-portable; a description on the inner type keeps `anyOf`. Evidence: `orNull` in `src/run-result.ts`, test "lists no `type` arrays" in `test/server.test.ts`.

### 2026-12-15 · A long tool call must send `notifications/progress`, or the Inspector drops it after 60 s
Send progress with `ctx.mcpReq._meta?.progressToken` (the Inspector restarts its 60 s clock on each one) instead of shortening the server's wait, which only returns `running` with no findings. A dropped call does not stop the paid run: read it with `get_findings`. Evidence: `progressBeat` in `src/tools/run-agent-on-pr.ts`; run `1eeb7c96` on PR #29 took 125 s and finished `done`.

## Recurring Errors & Fixes
<!-- error → cause → fix -->

## Session Notes
<!-- ### YYYY-MM-DD — 2–3 sentence summary -->

### 2026-12-15 — package created (T0–T6)
Built the five-tool stdio server as a thin HTTP client over the API, plus `GET /repos/:id/pulls/:number` in the server; 120 hermetic tests incl. a stdio smoke on the `.mcp.json` command. Plan-verifier PASS, architecture review 0 critical; two more v1 borderline decisions (pre-POST diff check, head_sha sync) recorded in plan §6.

### 2026-12-15 — get_blast_radius matches the card
The tool now returns per-symbol endpoints/crons, `degraded` / `reason` and explicit truncation; totals count `downstream` (distinct names), like the card, not `changed_symbols`. Checked live on upstream PRs #29, #303 and #318.

## Open Questions
<!-- unresolved items, conflicting entries to review -->

### 2026-12-15 · Do `verdict`/`score` agree with counts that skip dismissed findings?
`get_findings` and `run_agent_on_pr` pass the stored `verdict`/`score` through but count only non-dismissed findings, so after dismissals in the UI the model may see a "request_changes" verdict with few or no findings. Unverified whether the API recomputes score on dismiss. Evidence: `loadRunResult` in `src/run-result.ts` (`live`, `counts`).
