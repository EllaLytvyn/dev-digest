import { sql, type SQL } from 'drizzle-orm';
import * as t from './schema.js';

/**
 * How a finding was decided, as SQL conditions shared by the repositories that
 * count accept rates. "The later decision wins" when a finding has both timestamps.
 */
export const FINDING_ACCEPTED = sql`${t.findings.acceptedAt} is not null and (${t.findings.dismissedAt} is null or ${t.findings.acceptedAt} >= ${t.findings.dismissedAt})`;
export const FINDING_DISMISSED = sql`${t.findings.dismissedAt} is not null and (${t.findings.acceptedAt} is null or ${t.findings.dismissedAt} > ${t.findings.acceptedAt})`;

/** `count(*)` of the rows that match `cond`. */
export const countIf = (cond: SQL) => sql<number>`count(*) filter (where ${cond})`.mapWith(Number);
