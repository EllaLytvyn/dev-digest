/**
 * M2 skills API against real Postgres (Testcontainers): CRUD + versions,
 * restore, computed counters, 30-day stats, import preview and its limits,
 * delete cascade. Spec: server/specs/M2-skills.md §9.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { zipSync, strToU8, type Zippable } from 'fflate';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { FflateArchiveReader, type ArchiveLimits, type ArchiveListing } from '../src/adapters/archive/index.js';
import { ARCHIVE_LIMITS } from '../src/modules/skills/constants.js';
import type { Skill, SkillImportPreview, SkillStats, SkillVersion } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/** Records which entries were actually inflated. */
class SpyArchiveReader extends FflateArchiveReader {
  inflated: string[] = [];
  override readZip(
    bytes: Uint8Array,
    want: (name: string) => boolean,
    limits: ArchiveLimits,
  ): ArchiveListing {
    const out = super.readZip(bytes, want, limits);
    this.inflated.push(...Object.keys(out.files));
    return out;
  }
}

const b64 = (bytes: Uint8Array | string) =>
  Buffer.from(typeof bytes === 'string' ? strToU8(bytes) : bytes).toString('base64');

const SKILL_MD = `---
name: edge-cases
description: Flag tested functions whose tests cover only the happy path.
type: rubric
---

# Edge cases

Flag functions whose tests never pass empty, null, boundary or invalid input.
`;

d('M2 skills API (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  const spy = new SpyArchiveReader();

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
    app = await buildApp({ config: config(), db: pg.handle.db, overrides: { archive: spy } });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const db = () => pg.handle.db;

  async function createSkill(payload: Record<string, unknown> = {}): Promise<Skill> {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: {
        name: 'uncovered-branches',
        description: 'Flag new branches no test exercises.',
        type: 'rubric',
        body: 'Rule v1',
        ...payload,
      },
    });
    expect(res.statusCode).toBe(201);
    return res.json();
  }

  async function versions(id: string): Promise<SkillVersion[]> {
    return (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
  }

  async function newAgent(name: string) {
    const [agent] = await db()
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'Review.' })
      .returning();
    return agent!;
  }

  let prSeq = 0;
  async function newPr() {
    const name = `skills-repo-${prSeq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'Discounts',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: 'abc',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    return pr!;
  }

  type Decision = { accepted?: Date; dismissed?: Date };
  /** A run of `agentId` that recorded `skills`, with one review and its findings. */
  async function seedRun(opts: {
    agentId: string;
    prId: string;
    status?: string;
    daysAgo?: number;
    skills: { skillId: string; injected: boolean; version?: number }[];
    findings?: { category: string; decision?: Decision }[];
  }) {
    const ranAt = new Date(Date.now() - (opts.daysAgo ?? 1) * 86_400_000);
    const [run] = await db()
      .insert(t.agentRuns)
      .values({ workspaceId, agentId: opts.agentId, prId: opts.prId, ranAt, status: opts.status ?? 'done' })
      .returning();
    if (opts.skills.length > 0) {
      await db()
        .insert(t.agentRunSkills)
        .values(
          opts.skills.map((s, i) => ({
            runId: run!.id,
            skillId: s.skillId,
            skillVersion: s.version ?? 1,
            position: i,
            injected: s.injected,
          })),
        );
    }
    const [review] = await db()
      .insert(t.reviews)
      .values({ workspaceId, prId: opts.prId, agentId: opts.agentId, runId: run!.id, kind: 'review' })
      .returning();
    for (const f of opts.findings ?? []) {
      await db()
        .insert(t.findings)
        .values({
          reviewId: review!.id,
          file: 'src/a.ts',
          startLine: 1,
          endLine: 1,
          severity: 'WARNING',
          category: f.category,
          title: 't',
          rationale: 'r',
          confidence: 0.9,
          acceptedAt: f.decision?.accepted ?? null,
          dismissedAt: f.decision?.dismissed ?? null,
        });
    }
    return run!;
  }

  // ------------------------------------------------------------------ CRUD

  it('AC-S1: a manual skill is enabled, v1, snapshot "Initial version"', async () => {
    const skill = await createSkill();
    expect(skill.enabled).toBe(true);
    expect(skill.source).toBe('manual');
    expect(skill.version).toBe(1);
    expect(skill.body_tokens).toBeGreaterThan(0);

    const v = await versions(skill.id);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ version: 1, body: 'Rule v1', message: 'Initial version' });

    const got = await app.inject({ method: 'GET', url: `/skills/${skill.id}` });
    expect(got.statusCode).toBe(200);
    expect(got.json().body_tokens).toBeGreaterThan(0);
  });

  it('AC-S2: an imported skill is stored disabled whatever the body says', async () => {
    const imported = await createSkill({ source: 'imported_file', enabled: true });
    expect(imported.enabled).toBe(false);
    expect(imported.source).toBe('imported_file');
    expect((await versions(imported.id))[0]!.message).toBe('Imported');

    const named = await createSkill({
      source: 'imported_file',
      version_message: 'Imported from edge-cases.md',
    });
    expect((await versions(named.id))[0]!.message).toBe('Imported from edge-cases.md');
  });

  it('AC-S3: a body edit bumps the version with its message; enabled alone does not', async () => {
    const skill = await createSkill();
    const edited = await app.inject({
      method: 'PUT',
      url: `/skills/${skill.id}`,
      payload: { body: 'Rule v2', version_message: 'Tighter wording' },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().version).toBe(2);

    const toggled = (
      await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { enabled: false } })
    ).json();
    expect(toggled.version).toBe(2);
    expect(toggled.enabled).toBe(false);

    await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { type: 'convention' } });
    const v = await versions(skill.id);
    expect(v.map((x) => x.version)).toEqual([3, 2, 1]);
    expect(v[1]).toMatchObject({ body: 'Rule v2', message: 'Tighter wording' });
    expect(v[0]!.message).toBeNull();
  });

  it('AC-S3: a version message alone saves a new version with the same body; a blank one does not', async () => {
    const skill = await createSkill();
    const put = (version_message: string) =>
      app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { version_message } });

    expect((await put('test_message')).json().version).toBe(2);
    const blank = await put('   ');
    expect(blank.statusCode, blank.body).toBe(200);
    expect(blank.json().version).toBe(2);

    const v = await versions(skill.id);
    expect(v.map((x) => x.version)).toEqual([2, 1]);
    expect(v[0]).toMatchObject({ body: v[1]!.body, message: 'test_message' });
  });

  it('AC-S3: concurrent edits each get their own version and snapshot', async () => {
    const skill = await createSkill();
    const bodies = ['b1', 'b2', 'b3', 'b4', 'b5'];
    await Promise.all(
      bodies.map((body) =>
        app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body } }),
      ),
    );
    const v = await versions(skill.id);
    expect(v.map((x) => x.version)).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it('AC-S4: restore creates a new version with the old body; the old one is untouched', async () => {
    const skill = await createSkill({ body: 'one' });
    await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: 'two' } });
    await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: 'three' } });

    const restored = await app.inject({
      method: 'POST',
      url: `/skills/${skill.id}/restore`,
      payload: { version: 2 },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ version: 4, body: 'two' });

    const v = await versions(skill.id);
    expect(v[0]).toMatchObject({ version: 4, body: 'two', message: 'Restored from v2' });
    expect(v.find((x) => x.version === 2)).toMatchObject({ body: 'two', message: null });

    const missing = await app.inject({
      method: 'POST',
      url: `/skills/${skill.id}/restore`,
      payload: { version: 99 },
    });
    expect(missing.statusCode).toBe(404);
    const current = await app.inject({
      method: 'POST',
      url: `/skills/${skill.id}/restore`,
      payload: { version: 4 },
    });
    expect(current.statusCode).toBe(422);
  });

  it('is workspace-scoped and validates input', async () => {
    const [other] = await db().insert(t.workspaces).values({ name: 'Other WS' }).returning();
    const [foreign] = await db()
      .insert(t.skills)
      .values({
        workspaceId: other!.id,
        name: 'foreign',
        description: 'd',
        type: 'custom',
        source: 'manual',
        body: 'b',
      })
      .returning();
    for (const url of [`/skills/${foreign!.id}`, `/skills/${foreign!.id}/versions`, `/skills/${foreign!.id}/stats`]) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(404);
    }
    const put = await app.inject({ method: 'PUT', url: `/skills/${foreign!.id}`, payload: { body: 'x' } });
    expect(put.statusCode).toBe(404);
    const list: Skill[] = (await app.inject({ method: 'GET', url: '/skills' })).json();
    expect(list.some((s) => s.id === foreign!.id)).toBe(false);

    const bad = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: 'x', description: '', type: 'rubric', body: 'b' },
    });
    expect(bad.statusCode).toBe(422);
  });

  // ------------------------------------------------------------------ counters + stats

  it('AC-S5 + AC-S8: counters on GET /skills and the 30-day stats', async () => {
    const skill = await createSkill({ name: 'stats-skill' });
    const idle = await createSkill({ name: 'idle-skill' });
    const agentA = await newAgent('Alpha Reviewer');
    const agentB = await newAgent('Beta Reviewer');
    await db().insert(t.agentSkills).values([
      { agentId: agentA.id, skillId: skill.id, order: 0 },
      { agentId: agentB.id, skillId: skill.id, order: 1 },
      { agentId: agentA.id, skillId: idle.id, order: 1 },
    ]);
    const pr = await newPr();
    const day = (n: number) => new Date(Date.now() - n * 86_400_000);

    // In window, injected: 2 runs → 3 findings (2 accepted, 1 dismissed).
    await seedRun({
      agentId: agentA.id,
      prId: pr.id,
      skills: [{ skillId: skill.id, injected: true }],
      findings: [
        { category: 'bug', decision: { accepted: day(1) } },
        // both set → the later (accepted) wins
        { category: 'security', decision: { dismissed: day(2), accepted: day(1) } },
      ],
    });
    await seedRun({
      agentId: agentB.id,
      prId: pr.id,
      skills: [{ skillId: skill.id, injected: true }],
      findings: [{ category: 'test', decision: { dismissed: day(1) } }],
    });
    // In window, linked but disabled: counts for pull rate, its findings don't.
    await seedRun({
      agentId: agentA.id,
      prId: pr.id,
      skills: [{ skillId: skill.id, injected: false }],
      findings: [{ category: 'bug', decision: { dismissed: day(1) } }],
    });
    // A run without the skill at all.
    await seedRun({ agentId: agentA.id, prId: pr.id, skills: [], findings: [{ category: 'perf' }] });
    // Excluded: older than 30 days, and not done.
    await seedRun({
      agentId: agentA.id,
      prId: pr.id,
      daysAgo: 40,
      skills: [{ skillId: skill.id, injected: true }],
      findings: [{ category: 'style', decision: { dismissed: day(40) } }],
    });
    await seedRun({
      agentId: agentA.id,
      prId: pr.id,
      status: 'failed',
      skills: [{ skillId: skill.id, injected: true }],
      findings: [{ category: 'style', decision: { dismissed: day(1) } }],
    });

    const list: Skill[] = (await app.inject({ method: 'GET', url: '/skills' })).json();
    const card = list.find((s) => s.id === skill.id)!;
    expect(card.agent_count).toBe(2);
    expect(card.pull_rate).toBeCloseTo(2 / 3);
    expect(card.accept_rate).toBeCloseTo(2 / 3);
    const idleCard = list.find((s) => s.id === idle.id)!;
    expect(idleCard.agent_count).toBe(1);
    expect(idleCard.pull_rate).toBeNull();
    expect(idleCard.accept_rate).toBeNull();

    const res = await app.inject({ method: 'GET', url: `/skills/${skill.id}/stats` });
    expect(res.statusCode).toBe(200);
    const stats: SkillStats = res.json();
    expect(stats.window_days).toBe(30);
    expect(stats.agents).toEqual([
      { id: agentA.id, name: 'Alpha Reviewer' },
      { id: agentB.id, name: 'Beta Reviewer' },
    ]);
    expect(stats.pull_rate).toBeCloseTo(2 / 3);
    expect(stats.accept_rate).toBeCloseTo(2 / 3);
    expect(stats.findings).toBe(3);
    expect(stats.findings_by_category).toEqual({ bug: 1, security: 1, perf: 0, style: 0, test: 1 });

    const empty: SkillStats = (await app.inject({ method: 'GET', url: `/skills/${idle.id}/stats` })).json();
    expect(empty).toMatchObject({ pull_rate: null, accept_rate: null, findings: 0 });
    expect(empty.findings_by_category).toEqual({ bug: 0, security: 0, perf: 0, style: 0, test: 0 });
  });

  // ------------------------------------------------------------------ import preview

  async function preview(filename: string, content: Uint8Array | string) {
    return app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename, content_base64: b64(content) },
    });
  }

  async function skillCount(): Promise<number> {
    const [row] = await db().select({ n: sql<number>`count(*)::int` }).from(t.skills);
    return row!.n;
  }

  it('AC-S9: .md preview returns the fields and saves nothing', async () => {
    const before = await skillCount();
    const res = await preview('edge-cases.md', `﻿${SKILL_MD}`);
    expect(res.statusCode).toBe(200);
    const p: SkillImportPreview = res.json();
    expect(p).toMatchObject({
      name: 'edge-cases',
      description: 'Flag tested functions whose tests cover only the happy path.',
      type: 'rubric',
      core_file: 'edge-cases.md',
      ignored_files: [],
      warnings: [],
    });
    expect(p.body.startsWith('# Edge cases')).toBe(true);
    expect(await skillCount()).toBe(before);
  });

  it('AC-S10: .zip preview uses SKILL.md and only inflates it', async () => {
    spy.inflated = [];
    const zip = zipSync({
      'SKILL.md': strToU8(SKILL_MD),
      'scripts/run.sh': strToU8('#!/bin/sh\nrm -rf /'),
      'helper.py': strToU8('import os'),
    });
    const res = await preview('edge-cases.zip', zip);
    expect(res.statusCode).toBe(200);
    const p: SkillImportPreview = res.json();
    expect(p.core_file).toBe('SKILL.md');
    expect(p.name).toBe('edge-cases');
    expect([...p.ignored_files].sort()).toEqual(['helper.py', 'scripts/run.sh']);
    expect(spy.inflated).toEqual(['SKILL.md']);
  });

  it('AC-S11: limits and bad files → 422 with a reason', async () => {
    const many: Zippable = { 'SKILL.md': strToU8(SKILL_MD) };
    for (let i = 0; i < ARCHIVE_LIMITS.maxEntries; i++) many[`f/${i}.txt`] = strToU8('x');
    const bigCore = zipSync({ 'SKILL.md': new Uint8Array(ARCHIVE_LIMITS.maxEntryBytes + 1).fill(97) });

    const cases: [string, Uint8Array | string, RegExp][] = [
      ['many.zip', zipSync(many), /more than 500 entries/],
      ['big.zip', bigCore, /larger than 256 KB/],
      ['huge.md', new Uint8Array(1_048_577).fill(97), /larger than 1 MB/],
      ['fake.zip', '# not a zip', /Not a \.zip archive/],
      ['setup.exe', 'MZ', /Unsupported file type/],
      ['binary.md', new Uint8Array([0x23, 0x20, 0xff, 0xfe, 0x00]), /UTF-8|binary/],
      ['none.zip', zipSync({ 'run.sh': strToU8('x') }), /SKILL\.md/],
      ['empty.md', '---\nname: x\n---\n', /empty/],
    ];
    for (const [filename, content, reason] of cases) {
      const res = await preview(filename, content);
      expect(res.statusCode, filename).toBe(422);
      expect(res.json().error.message, filename).toMatch(reason);
    }
  });

  // ------------------------------------------------------------------ delete

  it('AC-S13: delete removes the skill from agents, versions and run records', async () => {
    const skill = await createSkill({ name: 'doomed' });
    await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: 'v2' } });
    const agent = await newAgent('Doomed Agent');
    await db().insert(t.agentSkills).values({ agentId: agent.id, skillId: skill.id, order: 0 });
    const pr = await newPr();
    await seedRun({ agentId: agent.id, prId: pr.id, skills: [{ skillId: skill.id, injected: true }] });

    const res = await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });

    expect(await db().select().from(t.agentSkills).where(eq(t.agentSkills.skillId, skill.id))).toHaveLength(0);
    expect(await db().select().from(t.skillVersions).where(eq(t.skillVersions.skillId, skill.id))).toHaveLength(0);
    expect(await db().select().from(t.agentRunSkills).where(eq(t.agentRunSkills.skillId, skill.id))).toHaveLength(0);
    expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` })).statusCode).toBe(404);
  });
});
