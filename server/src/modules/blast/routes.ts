import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrBlast } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { BlastService } from './service.js';

/** Blast radius. Workspace-scoped, DB-only read.  GET /pulls/:id/blast */
export default async function blastRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = new BlastService({
    repo: container.reviewRepo,
    repoIntel: container.repoIntel,
    indexEnabled: container.config.repoIntelEnabled,
  });

  app.get(
    '/pulls/:id/blast',
    { schema: { params: IdParams, response: { 200: PrBlast } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.get(workspaceId, req.params.id, req.log);
    },
  );
}
