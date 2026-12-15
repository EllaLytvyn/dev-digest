import { describe, it, expect } from 'vitest';
import { SmartDiffService } from '../src/modules/smart-diff/service.js';
import { NotFoundError } from '../src/platform/errors.js';

function svc(pullExists: boolean) {
  return new SmartDiffService({
    repo: {
      getPull: async (_ws, id) => (pullExists ? { id } : undefined),
      getPrFiles: async () => [{ path: 'src/a.ts', additions: 2, deletions: 1 }],
      reviewsForPull: async () => [
        { review: { agentId: 'A' }, findings: [{ file: 'src/a.ts', startLine: 7 }] },
        { review: { agentId: 'A' }, findings: [{ file: 'src/a.ts', startLine: 70 }] },
      ],
    },
  });
}

describe('SmartDiffService', () => {
  it('throws NotFoundError when the PR is not in the workspace', async () => {
    await expect(svc(false).get('ws', 'pr')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('builds the smart diff from files and the latest review findings', async () => {
    const d = await svc(true).get('ws', 'pr');
    expect(d.groups[0]!.files).toEqual([{ path: 'src/a.ts', additions: 2, deletions: 1, finding_lines: [7] }]);
    expect(d.split_suggestion.total_lines).toBe(3);
  });
});
