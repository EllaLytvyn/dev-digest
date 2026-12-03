/**
 * Conventions API against real Postgres with a mock LLM and a real temp checkout.
 * Spec: server/specs/M2-conventions.md.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import type { ConventionsView, ConventionSkillDraft, StructuredRequest } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const LOAD = "export const load = async () => {\n  try {\n    return await api.get('/blogs');\n  } catch (error) {\n    toast.error(MESSAGES.FETCH);\n  }\n};\n";
const API = "import axios from 'axios';\nexport const api = axios.create({ baseURL: BASE_URL });\n";

const toastRule = { category: 'error handling', rule: 'API errors are shown with toast and MESSAGES constants', evidence_path: 'src/load.js', evidence_snippet: 'toast.error(MESSAGES.FETCH);', confidence: 0.9 };
const axiosRule = { category: 'api layer', rule: 'HTTP access goes through the shared axios instance', evidence_path: 'src/api.js', evidence_snippet: 'axios.create({ baseURL: BASE_URL })', confidence: 0.7 };
const eslintRule = { category: 'lint', rule: 'Unused variables are lint errors', evidence_path: 'client/eslint.config.js', evidence_snippet: "'no-unused-vars': 'error'", confidence: 0.6 };
const inventedRule = { ...axiosRule, rule: 'Every request is retried three times', evidence_snippet: 'retry(3, request)' };
const ghostRule = { ...axiosRule, rule: 'Routes live in one file', evidence_path: 'src/ghost.js' };

d('Conventions API (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let root: string;
  let workspaceId: string;
  let repoId: string;
  let samples: string[];
  let sampleArgs: unknown[][];
  let llm: MockLLMProvider;
  const answer: { structuredBySchema: Record<string, unknown> } = { structuredBySchema: {} };
  const db = () => pg.handle.db;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'dd-conv-'));
    await mkdir(join(root, 'src'));
    await mkdir(join(root, 'client'));
    await writeFile(join(root, 'src/load.js'), LOAD);
    await writeFile(join(root, 'src/api.js'), API);
    await writeFile(join(root, 'client/eslint.config.js'), "export default [{ rules: { 'no-unused-vars': 'error' } }];\n");
    await writeFile(join(root, '.env'), 'SECRET=do-not-send\n');
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces);
    workspaceId = ws!.id;
    await db().insert(t.settings).values({
      workspaceId,
      key: 'feature_models',
      value: { conventions: { provider: 'openrouter', model: 'cheap/model' } },
    });
    llm = new MockLLMProvider('openai', answer);
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: db(),
      overrides: {
        llm: { openrouter: llm },
        git: new MockGitClient({ head: 'abc123' }),
        repoIntel: {
          getConventionSamples: async (...args: unknown[]) => {
            sampleArgs.push(args);
            return samples;
          },
        } as unknown as RepoIntel,
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    await rm(root, { recursive: true, force: true });
  });
  beforeEach(async () => {
    samples = ['src/load.js', 'src/api.js', 'src/missing.js'];
    sampleArgs = [];
    llm.calls.length = 0;
    answer.structuredBySchema = { ConventionExtraction: { candidates: [toastRule, axiosRule, eslintRule, inventedRule, ghostRule] } };
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'o', name: `r${Math.random()}`, fullName: `o/r${Math.random()}`, clonePath: root })
      .returning();
    repoId = repo!.id;
  });

  const extract = () => app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
  const view = async (): Promise<ConventionsView> =>
    (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json();
  const patch = (id: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'PATCH', url: `/conventions/${id}`, payload });
  const draft = (payload: Record<string, unknown> = {}) =>
    app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/skill-draft`, payload });
  const idOf = (v: ConventionsView, rule: { rule: string }) => v.candidates.find((c) => c.rule === rule.rule)!.id;

  it('never scanned → scan is null', async () => {
    expect(await view()).toEqual({ candidates: [], scan: null });
  });

  it('code picks the files, the model is called once, code drops candidates without evidence', async () => {
    const res = await extract();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ dropped: 2, scan: { sample_files: 2 } });
    expect(res.json().candidates.map((c: { rule: string }) => c.rule)).toEqual([toastRule.rule, axiosRule.rule, eslintRule.rule]);
    expect(res.json().candidates[0]).toMatchObject({
      evidence_path: 'src/load.js', evidence_start_line: 5, evidence_end_line: 5, evidence_sha: 'abc123',
      category: 'error handling', accepted: false, rejected: false,
    });

    expect(sampleArgs).toEqual([[repoId, 12]]);
    expect(llm.calls).toHaveLength(1);
    const req = llm.calls[0]!.req as StructuredRequest<unknown>;
    expect(req).toMatchObject({ model: 'cheap/model', schemaName: 'ConventionExtraction', maxRetries: 0 });
    const prompt = req.messages[1]!.content;
    expect(prompt).toContain('<untrusted source="src/load.js">');
    expect(prompt).toContain('client/eslint.config.js');
    expect(prompt).not.toContain('do-not-send');
  });

  it('accept, reject, reset and edit; an empty patch is harmless; bad input is 422', async () => {
    await extract();
    const id = idOf(await view(), toastRule);
    expect((await patch(id, { decision: 'accepted' })).json()).toMatchObject({ accepted: true, rejected: false });
    expect((await patch(id, { decision: 'rejected' })).json()).toMatchObject({ accepted: false, rejected: true });
    expect((await patch(id, { decision: 'pending' })).json()).toMatchObject({ accepted: false, rejected: false });
    expect((await patch(id, { rule: '  Show a toast  ' })).json().rule).toBe('Show a toast');
    const empty = await patch(id, {});
    expect(empty.statusCode, empty.body).toBe(200);
    expect((await patch(id, { rule: '   ' })).statusCode).toBe(422);
    expect((await patch(id, { decision: 'maybe' })).statusCode).toBe(422);
    expect((await patch('00000000-0000-4000-8000-000000000000', { decision: 'accepted' })).statusCode).toBe(404);
  });

  it('edited evidence must be real code of the same file', async () => {
    await extract();
    const id = idOf(await view(), toastRule);
    const ok = await patch(id, { evidence_snippet: "  return await api.get('/blogs');\n } catch (error) {\n toast.error(MESSAGES.FETCH);" });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ evidence_path: 'src/load.js', evidence_start_line: 3, evidence_end_line: 5, evidence_sha: 'abc123' });
    expect(ok.json().evidence_snippet).toContain('} catch (error) {');

    const before = await view();
    for (const snippet of ['toast.success("invented")', 'axios.create({ baseURL: BASE_URL })', '}']) {
      const bad = await patch(id, { evidence_snippet: snippet, rule: 'must not be saved either' });
      expect(bad.statusCode, snippet).toBe(422);
      expect(bad.json().error.message).toContain('This code is not in src/load.js');
    }
    expect((await patch('00000000-0000-4000-8000-000000000000', { evidence_snippet: 'toast.error' })).statusCode).toBe(404);
    expect(await view()).toEqual(before);
  });

  it('quick opposite clicks never leave a candidate both accepted and rejected', async () => {
    await extract();
    const id = idOf(await view(), toastRule);
    const all = await Promise.all(
      Array.from({ length: 10 }, (_, i) => patch(id, { decision: i % 2 ? 'accepted' : 'rejected' })),
    );
    expect(all.every((r) => r.statusCode === 200)).toBe(true);
    const c = (await view()).candidates.find((x) => x.id === id)!;
    expect(c.accepted).toBe(!c.rejected);
  });

  it('the draft has accepted rules only, even when a rejected id is requested', async () => {
    await extract();
    const v = await view();
    expect((await draft()).statusCode).toBe(422);
    await patch(idOf(v, toastRule), { decision: 'accepted', rule: 'Edited toast rule' });
    await patch(idOf(v, eslintRule), { decision: 'accepted' });
    await patch(idOf(v, axiosRule), { decision: 'rejected' });

    const all: ConventionSkillDraft = (await draft()).json();
    expect(all.body).toContain('Edited toast rule');
    expect(all.body).toContain(eslintRule.rule);
    expect(all.body).not.toContain(axiosRule.rule);

    const picked: ConventionSkillDraft = (await draft({ ids: [idOf(v, eslintRule), idOf(v, axiosRule)] })).json();
    expect(picked.ids).toEqual([idOf(v, eslintRule)]);
    expect((await draft({ ids: [idOf(v, axiosRule)] })).statusCode).toBe(422);

    // Saved through the existing skills API: convention + extracted, off unless asked.
    const { name, description, body, evidence_files } = all;
    const post = (extra: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/skills', payload: { name, description, body, evidence_files, type: 'convention', source: 'extracted', ...extra } });
    expect((await post({})).json()).toMatchObject({ type: 'convention', source: 'extracted', enabled: false, version: 1, evidence_files });
    expect((await post({ enabled: true })).json().enabled).toBe(true);
    // The new flag does not open a way round the old rules.
    expect((await post({ source: 'imported_file', enabled: true })).json().enabled).toBe(false);
    expect((await post({ source: 'manual', enabled: false })).json()).toMatchObject({ enabled: true, evidence_files: null });
  });

  it('a re-scan keeps decisions, does not repeat them and replaces the undecided', async () => {
    await extract();
    const v = await view();
    await patch(idOf(v, toastRule), { decision: 'accepted', rule: 'Edited beyond recognition' });
    await patch(idOf(v, axiosRule), { decision: 'rejected' });
    answer.structuredBySchema = {
      ConventionExtraction: { candidates: [toastRule, { ...axiosRule, confidence: 0.8 }, { ...eslintRule, rule: 'Lint forbids dead variables' }] },
    };
    await extract();
    expect((await view()).candidates.map((c) => c.rule).sort()).toEqual(
      ['Edited beyond recognition', axiosRule.rule, 'Lint forbids dead variables'].sort(),
    );
    const req = llm.calls[1]!.req as StructuredRequest<unknown>;
    expect(req.messages[1]!.content).toContain('Edited beyond recognition');
  });

  it('two scans at once: one model call, the other answers 409', async () => {
    // The first scan's model call waits until the second request has been answered.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const real = llm.completeStructured.bind(llm);
    const started = new Promise<void>((resolve) => {
      llm.completeStructured = async (req) => {
        resolve();
        await gate;
        return real(req);
      };
    });
    try {
      const first = extract();
      // light-my-request sends on the first then().
      const firstDone = first.then((r) => r.statusCode);
      await started;
      expect((await extract()).statusCode).toBe(409);
      release();
      expect(await firstDone).toBe(200);
    } finally {
      release();
      llm.completeStructured = real;
    }
    expect(llm.calls).toHaveLength(1);
    expect((await extract()).statusCode).toBe(200); // not stuck
  });

  it('a failed model call says why and changes nothing', async () => {
    await extract();
    const before = await view();
    answer.structuredBySchema = { ConventionExtraction: { candidates: 'oops' } };
    const res = await extract();
    expect(res.statusCode).toBe(502);
    expect(res.json().error.message).toContain('cheap/model did not return a usable answer');
    expect(await view()).toEqual(before);
  });

  it('a scan that finds nothing is still a scan', async () => {
    answer.structuredBySchema = { ConventionExtraction: { candidates: [] } };
    await extract();
    const v = await view();
    expect(v.candidates).toEqual([]);
    expect(v.scan).not.toBeNull();
  });

  it('no clone or no index → clear 422 and no model call', async () => {
    samples = [];
    expect((await extract()).json().error.message).toContain('no indexed source files');
    await db().update(t.repos).set({ clonePath: null }).where(eq(t.repos.id, repoId));
    const res = await extract();
    expect(res.statusCode).toBe(422);
    expect(res.json().error.message).toContain('not cloned yet');
    expect(llm.calls).toHaveLength(0);
  });

  it('is workspace-scoped', async () => {
    const [other] = await db().insert(t.workspaces).values({ name: 'Other' }).returning();
    const [repo] = await db().insert(t.repos).values({ workspaceId: other!.id, owner: 'x', name: 'y', fullName: 'x/y', clonePath: root }).returning();
    const [conv] = await db().insert(t.conventions).values({ workspaceId: other!.id, repoId: repo!.id, rule: 'foreign', accepted: true }).returning();
    for (const [method, url] of [['GET', ''], ['POST', '/extract'], ['POST', '/skill-draft']] as const) {
      const res = await app.inject({ method, url: `/repos/${repo!.id}/conventions${url}`, ...(url === '/skill-draft' ? { payload: {} } : {}) });
      expect(res.statusCode).toBe(404);
    }
    expect((await patch(conv!.id, { decision: 'rejected' })).statusCode).toBe(404);
    expect(llm.calls).toHaveLength(0);
  });
});
