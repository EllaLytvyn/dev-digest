/**
 * S2 (security hardening) — guards for an API that has no
 * authentication and is meant to be reached only from this machine.
 *
 * Binding to 127.0.0.1 (see `config.apiHost`) keeps other hosts on the LAN
 * out. It does NOT stop a web page in the user's own browser: via DNS
 * rebinding, `attacker.tld` can resolve to 127.0.0.1, and the browser then
 * sends requests to this API with `Host: attacker.tld`. CORS does not help —
 * a "simple" cross-origin POST is still delivered, only its response is
 * hidden. So every request is also checked here:
 *
 *  - `Host` must name an allowed hostname (port ignored).
 *  - `Origin`, when present, must be an allowed web origin. Non-browser
 *    clients (curl, the MCP server, the pre-push CLI) send no Origin and pass.
 *
 * Pure functions — the hook itself is wired in `app.ts`.
 */

/** Hostname part of a `Host` header value, lowercased, without port or trailing dot. */
export function hostnameOf(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  const value = hostHeader.trim().toLowerCase();
  if (value.length === 0) return null;
  let host: string;
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end === -1) return null;
    host = value.slice(1, end);
  } else {
    host = value.split(':')[0] ?? '';
  }
  host = host.replace(/\.$/, '');
  return host.length > 0 ? host : null;
}

export function isAllowedHost(hostHeader: string | undefined, allowedHosts: readonly string[]): boolean {
  const host = hostnameOf(hostHeader);
  return host !== null && allowedHosts.includes(host);
}

/** Hostnames that can only be reached from this machine. */
const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', '::1', 'localhost'];

/**
 * Gate for verbose prompt logging (`PROMPT_LOG_VERBOSE=true`).
 *
 * Returns `null` when verbose logging is allowed, otherwise a human-readable
 * reason it was refused. Verbose mode adds per-item file paths, sizes and short
 * fingerprints to the log record (never prompt content), which is fine on a
 * developer's own machine but not on a shared deployment.
 *
 * ALL three conditions must hold, because the API has no authentication:
 *  - `NODE_ENV === 'development'` — production and test never emit verbose logs;
 *  - `API_HOST` is loopback — a wider bind means other machines reach the API
 *    (and its SSE stream, which mirrors log records) and see someone else's data;
 *  - `API_ALLOWED_HOSTS` is empty — extra allowed hostnames mean a proxy or
 *    tunnel is exposing the API beyond loopback even if the bind is local.
 *
 * Fail-closed: any doubt yields a refusal; the caller falls back to basic logging.
 * `extraAllowedHosts` must be the user-supplied list only, not the built-in
 * loopback defaults.
 */
export function promptLogVerboseRefusal(args: {
  nodeEnv: string;
  apiHost: string;
  extraAllowedHosts: readonly string[];
}): string | null {
  if (args.nodeEnv !== 'development') return 'NODE_ENV is not development';
  // `API_HOST` is a bare bind address (no port), not a `Host` header: do not run
  // it through hostnameOf(), which would split a bare `::1` on its colons.
  const host = args.apiHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!LOOPBACK_HOSTS.includes(host)) return 'API_HOST is not loopback';
  if (args.extraAllowedHosts.length > 0) return 'API_ALLOWED_HOSTS is set';
  return null;
}

/** True when there is no Origin (non-browser client) or it is one of ours. */
export function isAllowedOrigin(origin: string | undefined, allowedOrigins: readonly string[]): boolean {
  if (origin === undefined) return true;
  return allowedOrigins.includes(origin.trim().toLowerCase().replace(/\/$/, ''));
}
