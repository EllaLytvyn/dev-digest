/**
 * Multi-statement writes are atomic.
 *
 * Each case fails on the pre-transaction code: concurrent agent edits all read
 * the same version and collapse into one snapshot; a failing re-index wiped the
 * previous index; a failing skill replace left the agent with no skills.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';
import { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('multi-statement writes run in one transaction', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function newAgent(repo: AgentsRepository, name: string) {
    return repo.insert({
      workspaceId,
      name,
      provider: 'openai',
      model: 'gpt-4o-mini',
      systemPrompt: 'Review.',
    });
  }

  it('concurrent config edits get distinct versions, each with its snapshot', async () => {
    const repo = new AgentsRepository(pg.handle.db);
    const agent = await newAgent(repo, 'Concurrent Agent');

    const models = ['m-a', 'm-b', 'm-c', 'm-d', 'm-e'];
    await Promise.all(models.map((model) => repo.update(workspaceId, agent.id, { model })));

    const after = await repo.getById(workspaceId, agent.id);
    expect(after!.version).toBe(1 + models.length);

    const versions = await pg.handle.db
      .select({ version: t.agentVersions.version })
      .from(t.agentVersions)
      .where(eq(t.agentVersions.agentId, agent.id))
      .orderBy(asc(t.agentVersions.version));
    expect(versions.map((v) => v.version)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('setSkills rolls back when an insert fails, keeping the previous links', async () => {
    const repo = new AgentsRepository(pg.handle.db);
    const agent = await newAgent(repo, 'Skills Agent');
    const [skill] = await pg.handle.db
      .insert(t.skills)
      .values({
        workspaceId,
        name: 'Rubric',
        description: 'd',
        type: 'rubric',
        source: 'manual',
        body: 'b',
      })
      .returning();
    await repo.setSkills(agent.id, [skill!.id]);

    const missingSkill = '00000000-0000-0000-0000-000000000000'; // violates the FK
    await expect(repo.setSkills(agent.id, [missingSkill])).rejects.toThrow();

    const links = await repo.linkedSkills(agent.id);
    expect(links.map((l) => l.skill.id)).toEqual([skill!.id]);
  });

  it('a failed full re-index leaves the previous symbols in place', async () => {
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: 'atomic', fullName: 'acme/atomic' })
      .returning();
    const repoId = r!.id;
    const repo = new RepoIntelRepository(pg.handle.db);
    const symbol = (name: string) => ({
      repoId,
      path: 'src/a.ts',
      name,
      kind: 'function',
      line: 1,
      endLine: 1,
      exported: true,
      signature: null,
      contentHash: 'h',
    });

    await repo.replaceAllSymbols(repoId, [symbol('keep')], []);

    // Two identical rows violate symbols_repo_path_name_kind_line_uq mid-insert.
    await expect(
      repo.replaceAllSymbols(repoId, [symbol('dup'), symbol('dup')], []),
    ).rejects.toThrow();

    const rows = await pg.handle.db
      .select({ name: t.symbols.name })
      .from(t.symbols)
      .where(eq(t.symbols.repoId, repoId));
    expect(rows.map((x) => x.name)).toEqual(['keep']);
  });
});
