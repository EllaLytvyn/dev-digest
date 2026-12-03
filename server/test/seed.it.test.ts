import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import { SEED_SKILLS, TEST_QUALITY_SKILLS } from '../src/db/seed-skills.js';
import * as t from '../src/db/schema.js';

const d = (await dockerAvailable()) ? describe : describe.skip;

/** M2 seed: the skill catalog and Test Quality Reviewer; re-running must not undo user edits. */
d('seed: skills and Test Quality Reviewer', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    ({ workspaceId } = await seed(pg.handle.db));
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const skillRows = () =>
    pg.handle.db.select().from(t.skills).where(eq(t.skills.workspaceId, workspaceId));
  const agentRows = () =>
    pg.handle.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, 'Test Quality Reviewer')));
  const linkedNames = async (agentId: string) =>
    (
      await pg.handle.db
        .select({ name: t.skills.name })
        .from(t.agentSkills)
        .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
        .where(eq(t.agentSkills.agentId, agentId))
        .orderBy(asc(t.agentSkills.order))
    ).map((r) => r.name);

  it('creates every skill with a v1 snapshot and links four to the agent, in order', async () => {
    const skills = await skillRows();
    expect(skills.map((s) => s.name).sort()).toEqual(SEED_SKILLS.map((s) => s.name).sort());
    expect(skills.filter((s) => !s.enabled).map((s) => s.name)).toEqual(['edge-cases']);

    const versions = await pg.handle.db.select().from(t.skillVersions);
    expect(versions).toHaveLength(SEED_SKILLS.length);
    expect(versions.every((v) => v.version === 1 && v.message)).toBe(true);

    const [agent] = await agentRows();
    expect(await linkedNames(agent!.id)).toEqual([...TEST_QUALITY_SKILLS]);
  });

  it('re-running keeps the user edits and links, and adds no duplicates', async () => {
    const [agent] = await agentRows();
    const [edge] = (await skillRows()).filter((s) => s.name === 'edge-cases');
    await pg.handle.db
      .update(t.skills)
      .set({ enabled: true, body: 'edited', version: 2 })
      .where(eq(t.skills.id, edge!.id));
    await pg.handle.db.delete(t.agentSkills).where(eq(t.agentSkills.agentId, agent!.id));

    await seed(pg.handle.db);

    const after = await skillRows();
    expect(after).toHaveLength(SEED_SKILLS.length);
    expect(after.find((s) => s.id === edge!.id)).toMatchObject({
      enabled: true,
      body: 'edited',
      version: 2,
    });
    expect(await agentRows()).toHaveLength(1);
    expect(await linkedNames(agent!.id)).toEqual([]);
  });
});
