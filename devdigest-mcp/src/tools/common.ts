import { z } from 'zod';
import { ToolError } from '../errors.js';
import { toolError, toolOk, type ToolErrorResult, type ToolOkResult } from '../format.js';
import type { Logger } from '../log.js';

/** Flat arguments shared by every tool, so the model learns each name once. */
export const repoArg = z
  .string()
  .describe('Repository as owner/name, e.g. "acme/shop". A short name works when only one repository has it.');

export const prArg = z.coerce.number().int().positive().max(2_147_483_647).describe('Pull request number on GitHub, e.g. 482.');

/** readOnly / destructive / idempotent / openWorld, per plan §10. */
export const READ_LOCAL = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;
export const READ_OPEN_WORLD = { ...READ_LOCAL, openWorldHint: true } as const;
export const PAID_RUN = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const;

export const UNEXPECTED_ERROR_TEXT =
  'DevDigest MCP failed unexpectedly. Nothing else was changed. See the server log (stderr) for details, then try again.';

/**
 * Runs a tool body. A `ToolError` becomes an error result the model can act on; anything
 * else is logged and replaced by a generic text, so no stack, path or secret reaches the model.
 */
export async function handle<T extends Record<string, unknown>>(
  log: Logger,
  fn: () => Promise<T>,
): Promise<ToolOkResult<T> | ToolErrorResult> {
  try {
    return toolOk(await fn());
  } catch (err) {
    if (err instanceof ToolError) return toolError(err.message);
    log.error('tool failed', err);
    return toolError(UNEXPECTED_ERROR_TEXT);
  }
}

/** `PrMeta.id` is nullable in the shared contract; a stored PR always has one. */
export function prIdOf(pull: { id?: string | null }, repoName: string, pr: number): string {
  if (!pull.id) {
    throw new ToolError(`PR ${pr} of ${repoName} has no stored id in DevDigest. Open it once in the web app, then try again.`);
  }
  return pull.id;
}
