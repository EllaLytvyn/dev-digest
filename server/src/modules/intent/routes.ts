import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrIntentRecord } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { buildIntentService } from './factory.js';

/**
 * PR intent. Workspace-scoped.
 *   GET  /pulls/:id/intent            → stored intent; computed (one cheap model call) when missing
 *   POST /pulls/:id/intent/recompute  → always recomputes
 */
export default async function intentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = buildIntentService(container);

  app.get(
    '/pulls/:id/intent',
    {
      schema: { params: IdParams, response: { 200: PrIntentRecord } },
      // A cache miss makes an LLM call; looser than recompute because normal loads hit the cache.
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getOrCompute(workspaceId, req.params.id, { info: (m) => req.log.info(m) });
    },
  );

  // Each call is a model call — tight limit, same shape as the review trigger.
  app.post(
    '/pulls/:id/intent/recompute',
    {
      schema: { params: IdParams, response: { 200: PrIntentRecord } },
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.recompute(workspaceId, req.params.id, { info: (m) => req.log.info(m) });
    },
  );
}
