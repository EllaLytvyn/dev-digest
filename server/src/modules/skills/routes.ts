import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  Skill,
  SkillCreate,
  SkillImportPreview,
  SkillImportRequest,
  SkillRestore,
  SkillStats,
  SkillUpdate,
  SkillVersion,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { IMPORT_BODY_LIMIT } from './constants.js';
import { SkillsService } from './service.js';

/**
 * M2 — skills module. All routes are workspace-scoped.
 *   GET    /skills                  → Skill[] + agent_count / pull_rate / accept_rate
 *   GET    /skills/:id              → Skill + body_tokens
 *   POST   /skills                  → create (imported → disabled), v1 snapshot
 *   PUT    /skills/:id              → update; content change → version + 1
 *   DELETE /skills/:id              → delete (versions, links, run records cascade)
 *   GET    /skills/:id/versions     → body snapshots, newest first
 *   POST   /skills/:id/restore      → new version with an old body
 *   GET    /skills/:id/stats        → 30-day stats
 *   POST   /skills/import/preview   → parse an uploaded .md / .zip, saves nothing
 */

const Ok = z.object({ ok: z.literal(true) });

export default async function skillsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new SkillsService({
    repo: app.container.skillsRepo,
    archive: app.container.archive,
    tokenizer: app.container.tokenizer,
  });

  app.get('/skills', { schema: { response: { 200: z.array(Skill) } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId);
  });

  app.get(
    '/skills/:id',
    { schema: { params: IdParams, response: { 200: Skill } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.get(workspaceId, req.params.id);
    },
  );

  app.post(
    '/skills',
    { schema: { body: SkillCreate, response: { 201: Skill } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await service.create(workspaceId, req.body);
      return reply.status(201).send(skill);
    },
  );

  app.put(
    '/skills/:id',
    { schema: { params: IdParams, body: SkillUpdate, response: { 200: Skill } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.update(workspaceId, req.params.id, req.body);
    },
  );

  app.delete(
    '/skills/:id',
    { schema: { params: IdParams, response: { 200: Ok } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      await service.delete(workspaceId, req.params.id);
      return { ok: true as const };
    },
  );

  app.get(
    '/skills/:id/versions',
    { schema: { params: IdParams, response: { 200: z.array(SkillVersion) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.listVersions(workspaceId, req.params.id);
    },
  );

  app.post(
    '/skills/:id/restore',
    { schema: { params: IdParams, body: SkillRestore, response: { 200: Skill } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.restore(workspaceId, req.params.id, req.body.version);
    },
  );

  app.get(
    '/skills/:id/stats',
    { schema: { params: IdParams, response: { 200: SkillStats } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.stats(workspaceId, req.params.id);
    },
  );

  app.post(
    '/skills/import/preview',
    {
      // base64 of a ≤ 1 MB file + envelope; the app-wide cap is 1 MB.
      bodyLimit: IMPORT_BODY_LIMIT,
      schema: { body: SkillImportRequest, response: { 200: SkillImportPreview } },
    },
    async (req) => {
      await getContext(app.container, req);
      return service.previewImport(req.body);
    },
  );
}
