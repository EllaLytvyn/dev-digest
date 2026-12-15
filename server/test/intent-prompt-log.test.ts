import { describe, expect, it } from 'vitest';
import type { Intent, UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { IntentService } from '../src/modules/intent/service.js';
import type { IntentLog, IntentPull, IntentRepo, IntentServiceDeps } from '../src/modules/intent/service.js';

// The classifier prompt carries untrusted PR text. These tests prove none of it reaches the
// structured `prompt_assembly` record, in basic or verbose detail.

const BODY_MARKER = 'PR-BODY-33';
const PLAN_MARKER = 'PLAN-MARKER-42';
const ISSUE_MARKER = 'ISSUE-BODY-12';
const SECRET = 'sk_live_xxx';
const FORBIDDEN = [BODY_MARKER, PLAN_MARKER, ISSUE_MARKER, SECRET];

const pull: IntentPull = {
  id: 'pr-1',
  repoId: 'repo-1',
  number: 7,
  title: 'Add billing',
  body: `## Implementation plan\n${BODY_MARKER}\nSee docs/plans/x.md\nCloses #12`,
};
const repo: IntentRepo = { owner: 'o', name: 'r', clonePath: '/tmp/clone' };
const diff: UnifiedDiff = {
  raw: `+  stripeKey: "${SECRET}"`,
  files: [
    {
      path: 'src/billing.ts',
      additions: 1,
      deletions: 0,
      hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1 } as never],
    },
  ],
};

function setup(opts: { verbose: boolean; stored?: Intent }) {
  const upserts: Intent[] = [];
  const llm = new MockLLMProvider('openai', {
    structured: { intent: 'Add billing.', in_scope: ['billing'], out_of_scope: [] },
  });
  const records: Record<string, unknown>[] = [];
  const log: IntentLog = {
    info: (_m, data) => {
      if (data !== undefined) records.push(data as Record<string, unknown>);
    },
  };
  const deps: IntentServiceDeps = {
    repo: {
      getPull: async () => pull,
      getRepo: async () => repo,
      getIntent: async () => opts.stored,
      upsertIntent: async (_id, intent) => {
        upserts.push(intent);
      },
    },
    loadDiff: async () => diff,
    getIssue: async () => ({ title: 'Issue title', body: ISSUE_MARKER }),
    readFileAtRef: async () => {
      throw new Error('not on PR head');
    },
    readFile: async () => `# Plan\n${PLAN_MARKER}`,
    resolveModel: async () => ({ provider: 'openai', model: 'gpt-test' }),
    llm: async () => llm,
    promptLogVerbose: opts.verbose,
  };
  return { service: new IntentService(deps), log, records, upserts };
}

const sectionOf = (rec: Record<string, unknown>, name: string) =>
  (rec.sections as { name: string; items?: { label: string }[]; fingerprint?: string }[]).find((s) => s.name === name);

describe('intent prompt_assembly record', () => {
  it('basic: one metadata-only record, correlated, no content and no verbose fields', async () => {
    const { service, log, records } = setup({ verbose: false });
    await service.recompute('ws', 'pr-1', log, { correlationId: 'corr-1' });

    const recs = records.filter((r) => r.event === 'prompt_assembly');
    expect(recs).toHaveLength(1);
    const rec = recs[0]!;
    expect(rec).toMatchObject({ component: 'intent', correlationId: 'corr-1', model: 'gpt-test', detail: 'basic' });
    const names = (rec.sections as { name: string }[]).map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['plan', 'changed_files']));

    const json = JSON.stringify(rec);
    for (const m of FORBIDDEN) expect(json).not.toContain(m);
    expect(json).not.toContain('fingerprint');
    expect(json).not.toContain('"items"');
  });

  it('verbose: plan path appears as an item label, content still never does', async () => {
    const { service, log, records } = setup({ verbose: true });
    await service.recompute('ws', 'pr-1', log, { correlationId: 'corr-1' });

    const rec = records.find((r) => r.event === 'prompt_assembly')!;
    expect(rec.detail).toBe('verbose');
    expect(sectionOf(rec, 'plan')?.items?.map((i) => i.label)).toContain('docs/plans/x.md');
    const json = JSON.stringify(rec);
    for (const m of FORBIDDEN) expect(json).not.toContain(m);
  });

  it('a sink that throws on the prompt_assembly record does not break recompute: intent returned and persisted', async () => {
    const { service, upserts } = setup({ verbose: false });
    let threw = 0;
    const log: IntentLog = {
      info: (_m, data) => {
        if ((data as { event?: string } | undefined)?.event === 'prompt_assembly') {
          threw++;
          throw new Error('sink down');
        }
      },
    };

    const res = await service.recompute('ws', 'pr-1', log, { correlationId: 'corr-1' });

    // contract: logging failures are swallowed — the classification result is still returned...
    expect(threw).toBe(1); // guards against a vacuous pass: the sink really was hit and really threw
    expect(res).toMatchObject({ pr_id: 'pr-1', intent: 'Add billing.', in_scope: ['billing'], out_of_scope: [] });
    // ...and still written to storage
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({ intent: 'Add billing.' });
  });

  it('stored intent → no prompt record (no LLM call, nothing assembled)', async () => {
    const stored: Intent = { intent: 'Stored.', in_scope: [], out_of_scope: [] };
    const { service, log, records } = setup({ verbose: false, stored });
    await service.computeForRun('ws', pull, repo, diff, log, { correlationId: 'corr-1' });
    expect(records.filter((r) => r.event === 'prompt_assembly')).toHaveLength(0);
  });
});
