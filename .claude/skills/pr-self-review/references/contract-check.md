# @contract-check: cross-package API contract

A synthetic "skill" used only by pr-self-review. Each skill reviewer sees one package, so none
of them notices a server change that silently breaks the client. This check looks across the
boundary. Rule IDs are `CON-*` in `severity-rubric.md`.

## The contract surface in DevDigest
- **Shared Zod contracts:** two copies that must stay in sync, `server/src/vendor/shared/contracts/*`
  and `client/src/vendor/shared/contracts/*`. Both are imported as `@devdigest/shared`.
  The scripts already flag a one-sided edit (`DNT-VENDOR-ONE-SIDED`); do not repeat it.
- **Server routes:** `server/src/modules/*/routes.ts`, with method, path, and `schema:`
  (body, params, querystring, response).
- **Client calls:** `client/src/lib/api.ts` (the only HTTP client), plus the data hooks in
  `client/src/lib/hooks/` and components that read response fields.
- **reviewer-core types** consumed by the server (`reviewer-core/src/**/types.ts`).

## What to do
1. For each changed route, contract or type in the diff, list what changed: path or method,
   added, removed or renamed fields, optional to required, enum values, response status codes.
2. For each change, grep the **other side** for its consumers: client for a server change,
   server for a client change. Search for the route path string, the schema or type name,
   and the field names.
3. A consumer that still uses the old shape and is not updated in this diff is a `CON-01` or
   `CON-02` critical. Quote both sides in `evidence` (producer line and consumer line).
4. A new server field the feature obviously needs but the client never reads or types is a
   `CON-10` major.
5. Purely additive, optional changes with no consumer impact are not findings.

Use the server-side file as `file` and `line` when the producer changed. Use the client file
when the consumer changed.
