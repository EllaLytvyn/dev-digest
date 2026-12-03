import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ConventionCandidate,
  ConventionPatch,
  ConventionSkillDraft,
  ConventionSkillDraftRequest,
  ConventionsExtractResult,
  ConventionsView,
} from '@devdigest/shared';
import { findCheckoutFiles } from '../../platform/checkout-files.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { renderPrompt } from '../../platform/prompts.js';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EXCLUDED_DIRS } from '../repo-intel/constants.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { CONFIG_SEARCH, CONVENTIONS_FEATURE, SYSTEM_PROMPT_TEMPLATE } from './constants.js';
import { isConfigFile } from './helpers.js';
import { ConventionsService } from './service.js';

/**
 * Conventions Extractor. All routes are workspace-scoped.
 *   GET   /repos/:id/conventions              → candidates + last scan (null = never run)
 *   POST  /repos/:id/conventions/extract      → scan: code picks files, one model call, code verifies
 *   PATCH /conventions/:id                    → accept / reject / reset, edit the rule text
 *   POST  /repos/:id/conventions/skill-draft  → skill body from ACCEPTED candidates, saves nothing
 */
export default async function conventionsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = new ConventionsService({
    repo: container.conventionsRepo,
    repos: container.pullsRepo,
    repoIntel: container.repoIntel,
    findConfigs: (root) =>
      findCheckoutFiles(root, isConfigFile, { ...CONFIG_SEARCH, excludedDirs: EXCLUDED_DIRS }),
    readFile: (root, path) => readContainedFile(root, path),
    headSha: ({ owner, name }) => container.git.currentHead({ owner, name }),
    resolveModel: (workspaceId) => resolveFeatureModel(container, workspaceId, CONVENTIONS_FEATURE),
    llm: (provider) => container.llm(provider),
    systemPrompt: () => renderPrompt(SYSTEM_PROMPT_TEMPLATE, {}),
  });

  app.get(
    '/repos/:id/conventions',
    { schema: { params: IdParams, response: { 200: ConventionsView } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.view(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/conventions/extract',
    { schema: { params: IdParams, response: { 200: ConventionsExtractResult } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.extract(workspaceId, req.params.id);
    },
  );

  app.patch(
    '/conventions/:id',
    { schema: { params: IdParams, body: ConventionPatch, response: { 200: ConventionCandidate } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.update(workspaceId, req.params.id, req.body);
    },
  );

  app.post(
    '/repos/:id/conventions/skill-draft',
    { schema: { params: IdParams, body: ConventionSkillDraftRequest, response: { 200: ConventionSkillDraft } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.skillDraft(workspaceId, req.params.id, req.body);
    },
  );
}
