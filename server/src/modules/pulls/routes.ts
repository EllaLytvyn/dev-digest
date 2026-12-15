import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrDetail, PrReviewComment } from '@devdigest/shared';
import { PrCommentInput, PrMeta } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { PullsService } from './service.js';

/** `/repos/:id/pulls/:number` — id is a uuid; number is bounded to Postgres int4. */
const RepoPullParams = z.object({
  id: z.string().uuid(),
  number: z.coerce.number().int().positive().max(2_147_483_647),
});

/**
 * F1 — pulls module. PR import via Octokit (list + per-PR detail).
 *   GET  /repos/:id/pulls    → list PRs for a repo (open + recently merged/closed,
 *                              synced from GitHub, persisted). `status` is the
 *                              derived review status.
 *   GET  /repos/:id/pulls/:number → one PR by number, from the local DB only (no GitHub)
 *   GET  /pulls/:id          → full PR detail (diff/files, commits, body, linked issue)
 *   GET  /pulls/:id/comments → inline review comments, proxied live to GitHub
 *   POST /pulls/:id/comments → create one inline comment on GitHub
 *
 * Import is idempotent (unique repo_id+number). Review trigger is MANUAL and
 * owned by A2 — this module only imports/reads. Logic lives in PullsService.
 */
export default async function pullsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const pulls = new PullsService({
    repo: container.pullsRepo,
    github: () => container.github(),
    log: app.log,
  });

  app.get('/repos/:id/pulls', { schema: { params: IdParams } }, async (req): Promise<PrMeta[]> => {
    const { workspaceId } = await getContext(container, req);
    return pulls.listForRepo(workspaceId, req.params.id);
  });

  app.get(
    '/repos/:id/pulls/:number',
    { schema: { params: RepoPullParams, response: { 200: PrMeta } } },
    async (req): Promise<PrMeta> => {
      const { workspaceId } = await getContext(container, req);
      return pulls.getByNumber(workspaceId, req.params.id, req.params.number);
    },
  );

  app.get('/pulls/:id', { schema: { params: IdParams } }, async (req): Promise<PrDetail> => {
    const { workspaceId } = await getContext(container, req);
    return pulls.getDetail(workspaceId, req.params.id);
  });

  app.get(
    '/pulls/:id/comments',
    { schema: { params: IdParams } },
    async (req): Promise<PrReviewComment[]> => {
      const { workspaceId } = await getContext(container, req);
      return pulls.listComments(workspaceId, req.params.id);
    },
  );

  app.post(
    '/pulls/:id/comments',
    { schema: { params: IdParams, body: PrCommentInput } },
    async (req): Promise<PrReviewComment> => {
      const { workspaceId } = await getContext(container, req);
      return pulls.postComment(workspaceId, req.params.id, req.body);
    },
  );
}
