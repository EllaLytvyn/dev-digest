# devdigest-mcp

A local stdio MCP server for Claude Code. It is a thin HTTP client over the DevDigest API: it holds no state, runs no reviews itself and talks only to a loopback API.

## Setup

1. Start the API from the repository root: `./scripts/dev.sh` (add `--no-client` for the API only). It also installs this package's dependencies.
2. Open the repository in Claude Code. The root `.mcp.json` registers the server as `devdigest`; approve it when asked. Check with `claude mcp list`.

The server starts even when the API is down. Tools then answer with an error that says to run `./scripts/dev.sh`.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | API origin. Must be `http`, a loopback host, with no credentials, path or query. |
| `DEVDIGEST_RUN_WAIT_SECONDS` | `180` | How long `run_agent_on_pr` waits for a run (0 to 600) before returning `status: "running"`. |

No secrets are used or needed. A bad value stops the server with exit code 1 and a line on stderr.

## Tools

| Tool | Use it to | Cost |
|---|---|---|
| `list_agents` | list review agents (id, name, description, model, enabled) | free |
| `run_agent_on_pr` | run one agent on a pull request and get verdict and findings | **paid model run** |
| `get_findings` | read findings of a review that already ran (only `pr` is required; `repo` and `agent` narrow it down) | free |
| `get_conventions` | read the accepted coding conventions of a repository | free |
| `get_blast_radius` | see symbols, callers, endpoints and crons a pull request affects | free |

`repo` is `owner/name` (a short name works when unique); `pr` is the GitHub pull request number. `run_agent_on_pr` is never retried automatically. If it is still running when the wait ends, read the result later with `get_findings`. While it waits it sends progress notifications every 3 s to clients that ask for them.

Each finding has `severity`, `category`, `title`, `file`, `line`, `rationale` and, when the agent gave one, `suggestion`. The worst come first, at most 30 (the rest are in the web app). When the latest run failed, `get_findings` returns the previous finished one and says so in `hint`.

`get_blast_radius` returns the same numbers as the Blast radius card on the PR page:

- `totals`: distinct changed symbols, callers (exact, even when the list is cut), endpoints and crons. Each symbol also has its own `callers_total`, `callers`, `endpoints` and `crons`.
- `degraded` / `reason`: the index is missing or incomplete (`flag_off`, `index_failed`, `index_partial`, `repo_too_large`, `no_data`). This is a normal answer, not an error; with `index_partial` the data is real but some callers may be missing.
- `indexed_sha`: the commit the caller line numbers belong to. It is not the PR head.
- `truncated`: the output was cut (10 symbols; 5 callers, endpoints and crons per symbol; 20 endpoints and 20 crons in total). `hint` then says how much is shown, and what to do when the index is not complete.

Text inside results comes from repositories and is untrusted data.

## Checking it

- Inspector: `npm run inspect`, then list the tools and call `list_agents`. `run_agent_on_pr` there waits up to 600 s and returns the findings; its progress notifications stop the Inspector from dropping the call after 60 s.
- Claude Code: ask "list the DevDigest agents".
- Tests: `npm test` and `npm run typecheck`. They need `server/node_modules` (the shared contracts resolve Zod 3 from there).

## Common errors

| Message starts with | Cause and fix |
|---|---|
| `DevDigest API is not reachable` | The API is not running. Run `./scripts/dev.sh`. |
| `DEVDIGEST_API_URL must look like` | Fix the URL in `.mcp.json` or the environment. |
| Server fails to start in Claude Code | Dependencies missing: run `npm ci` in `devdigest-mcp/`. |
