/**
 * M2 lab fixture (opt-in): a PR for the Test Quality Reviewer control experiment
 * (server/specs/M2-skills.md §10.3).
 *
 * Inserts PR #9001 "Add discount calculation" into the FIRST repo of the default
 * workspace in the local dev DB: a new `applyDiscount(price, pct)` with a throw
 * branch (`pct > 100`), an early return (`pct === 0`) and an unguarded negative
 * pct — and a test file that covers ONLY the happy path.
 *
 * Why patches matter: the seeded repo is never cloned, so a review falls back to
 * `pr_files.patch` (diff-loader.ts `diffFromPrFiles`). NULL patches ⇒ empty diff
 * ⇒ 0 findings (server/INSIGHTS "Reviewing the seeded PR #482…"). Every row here
 * carries real unified-diff hunks.
 *
 * Idempotent: upserts on (repo_id, number) and replaces the PR's files/commits.
 * Re-running also clears `last_reviewed_sha`, so the PR returns to "Needs review".
 * Past runs/reviews of the PR are kept.
 *
 * Usage (from server/):  pnpm exec tsx scripts/fixture-test-quality-pr.ts
 */
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import * as t from '../src/db/schema.js';

export const FIXTURE_PR_NUMBER = 9001;
export const FIXTURE_PR_TITLE = 'Add discount calculation';
export const FIXTURE_PR_BRANCH = 'feat/discount-calculation';
export const FIXTURE_PR_AUTHOR = 'lab.student';

export const FIXTURE_PR_BODY = [
  'Adds `applyDiscount(price, pct)` for the checkout page.',
  '',
  '- rejects discounts above 100%',
  '- 0% returns the price unchanged',
  '- result rounded to whole cents',
  '',
  'Covered by a unit test.',
].join('\n');

export interface FixtureFile {
  path: string;
  content: string;
}

/** Source under review: one throw branch, one early return, no guard for pct < 0. */
export const DISCOUNT_SOURCE = `/**
 * Apply a percentage discount to a price.
 *
 * @param price amount in cents
 * @param pct   discount in percent (0–100)
 * @returns the discounted price, rounded to whole cents
 */
export function applyDiscount(price: number, pct: number): number {
  if (pct > 100) {
    throw new RangeError(\`Discount cannot exceed 100% (got \${pct})\`);
  }
  if (pct === 0) {
    return price;
  }
  const discounted = price - (price * pct) / 100;
  return Math.round(discounted);
}
`;

/** The test: a single happy-path case — no 0, 100, >100, negative or invalid input. */
export const DISCOUNT_TEST_SOURCE = `import { describe, it, expect } from 'vitest';
import { applyDiscount } from './discount';

describe('applyDiscount', () => {
  it('applies a 20% discount', () => {
    expect(applyDiscount(1000, 20)).toBe(800);
  });
});
`;

export const FIXTURE_FILES: readonly FixtureFile[] = [
  { path: 'src/pricing/discount.ts', content: DISCOUNT_SOURCE },
  { path: 'src/pricing/discount.test.ts', content: DISCOUNT_TEST_SOURCE },
];

/**
 * Unified-diff hunk for a NEW file, in the shape GitHub stores in `patch`
 * (no `diff --git` / `---` / `+++` headers — diffFromPrFiles adds them).
 * No trailing newline: the diff parser would read a trailing empty line as an
 * extra context line.
 */
export function buildNewFilePatch(content: string): string {
  const lines = content.endsWith('\n') ? content.slice(0, -1).split('\n') : content.split('\n');
  return [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)].join('\n');
}

export interface FixturePrFile {
  path: string;
  additions: number;
  deletions: number;
  patch: string;
}

/** Pure: the pr_files rows for the fixture PR. */
export function buildFixturePatches(files: readonly FixtureFile[] = FIXTURE_FILES): FixturePrFile[] {
  return files.map((f) => {
    const patch = buildNewFilePatch(f.content);
    return { path: f.path, additions: patch.split('\n').length - 1, deletions: 0, patch };
  });
}

/** Deterministic fake head SHA: changes only when the fixture content changes. */
export function fixtureHeadSha(files: readonly FixturePrFile[]): string {
  const h = createHash('sha1');
  for (const f of files) h.update(`${f.path}\n${f.patch}\n`);
  return h.digest('hex');
}

export interface FixtureResult {
  workspaceId: string;
  repoId: string;
  repoFullName: string;
  prId: string;
  number: number;
}

/** Upsert the fixture PR into the first repo of the given workspace. */
export async function upsertFixturePr(db: Db, workspaceName: string): Promise<FixtureResult> {
  const [ws] = await db.select().from(t.workspaces).where(eq(t.workspaces.name, workspaceName));
  if (!ws) throw new Error(`Workspace "${workspaceName}" not found — run \`pnpm db:seed\` first.`);

  const [repo] = await db
    .select()
    .from(t.repos)
    .where(eq(t.repos.workspaceId, ws.id))
    .orderBy(asc(t.repos.createdAt))
    .limit(1);
  if (!repo) throw new Error('No repo in the default workspace — run `pnpm db:seed` first.');

  const files = buildFixturePatches();
  const headSha = fixtureHeadSha(files);
  const additions = files.reduce((n, f) => n + f.additions, 0);
  const now = new Date();

  const prId = await db.transaction(async (tx) => {
    const [pr] = await tx
      .insert(t.pullRequests)
      .values({
        workspaceId: ws.id,
        repoId: repo.id,
        number: FIXTURE_PR_NUMBER,
        title: FIXTURE_PR_TITLE,
        author: FIXTURE_PR_AUTHOR,
        branch: FIXTURE_PR_BRANCH,
        base: repo.defaultBranch,
        headSha,
        lastReviewedSha: null,
        additions,
        deletions: 0,
        filesCount: files.length,
        status: 'open',
        body: FIXTURE_PR_BODY,
        openedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [t.pullRequests.repoId, t.pullRequests.number],
        set: {
          title: FIXTURE_PR_TITLE,
          author: FIXTURE_PR_AUTHOR,
          branch: FIXTURE_PR_BRANCH,
          base: repo.defaultBranch,
          headSha,
          lastReviewedSha: null,
          additions,
          deletions: 0,
          filesCount: files.length,
          status: 'open',
          body: FIXTURE_PR_BODY,
          updatedAt: now,
        },
      })
      .returning({ id: t.pullRequests.id });
    const id = pr!.id;

    await tx.delete(t.prFiles).where(eq(t.prFiles.prId, id));
    await tx.insert(t.prFiles).values(files.map((f) => ({ prId: id, ...f })));

    await tx.delete(t.prCommits).where(eq(t.prCommits.prId, id));
    await tx.insert(t.prCommits).values({
      prId: id,
      sha: headSha,
      message: 'feat(pricing): add applyDiscount with a unit test',
      author: FIXTURE_PR_AUTHOR,
      committedAt: now,
    });
    return id;
  });

  // Read back through the unique key: proves the upsert hit (repo_id, number).
  const [check] = await db
    .select({ id: t.pullRequests.id })
    .from(t.pullRequests)
    .where(and(eq(t.pullRequests.repoId, repo.id), eq(t.pullRequests.number, FIXTURE_PR_NUMBER)));
  if (check?.id !== prId) throw new Error('Fixture PR upsert did not round-trip.');

  return {
    workspaceId: ws.id,
    repoId: repo.id,
    repoFullName: repo.fullName,
    prId,
    number: FIXTURE_PR_NUMBER,
  };
}

async function main(): Promise<void> {
  await import('dotenv/config');
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required (server/.env).');
    process.exit(1);
  }
  const { createDb } = await import('../src/db/client.js');
  const { DEFAULT_WORKSPACE_NAME } = await import('../src/db/seed.js');
  const handle = createDb(url, { max: 1 });
  try {
    const r = await upsertFixturePr(handle.db, DEFAULT_WORKSPACE_NAME);
    console.log(`✓ fixture PR #${r.number} "${FIXTURE_PR_TITLE}" in ${r.repoFullName}`);
    console.log(`  pr id:   ${r.prId}`);
    console.log(`  repo id: ${r.repoId}`);
    console.log(`  open:    http://localhost:3000/repos/${r.repoId}/pulls/${r.number}`);
    console.log('  status:  Needs review (last_reviewed_sha cleared; re-run anytime)');
  } finally {
    await handle.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('✗ fixture failed:', err);
    process.exit(1);
  });
}
