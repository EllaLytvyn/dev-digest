/**
 * Onion Architecture guardrails for server + reviewer-core.
 * Rules are explained in .claude/skills/onion-architecture/ (SKILL.md + references/).
 *
 * Run (from server/):
 *   pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known
 * Existing violations live in .dependency-cruiser-known-violations.json (baseline).
 * Fix one → regenerate the baseline so it can only shrink:
 *   pnpm exec depcruise-baseline src ../reviewer-core/src --config .dependency-cruiser.cjs
 */

const SDKS =
  'node_modules/(octokit|@octokit|simple-git|openai|@anthropic-ai|@ast-grep|@vscode/ripgrep|js-tiktoken|dependency-cruiser|graphology|fflate)';
const DRIZZLE = 'node_modules/(drizzle-orm|postgres)/';
const HTTP = 'node_modules/(fastify|@fastify|fastify-plugin|fastify-sse-v2|fastify-type-provider-zod)/';
const TESTS = '\\.test\\.ts$|^src/adapters/mocks\\.ts$|^(src|\\.\\./reviewer-core/src)/.*/__tests__/';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    // ── Core (domain model + ports): @devdigest/shared and reviewer-core ──
    {
      name: 'core-no-outer-layers',
      comment:
        'Domain core (vendor/shared, reviewer-core) must not import server modules, adapters, platform or db. Dependencies point inward only.',
      severity: 'error',
      from: { path: '^(src/vendor/shared|\\.\\./reviewer-core/src)/' },
      to: { path: '^src/(modules|adapters|platform|db)/' },
    },
    {
      name: 'core-no-frameworks',
      comment: 'Domain core must not import HTTP or persistence frameworks.',
      severity: 'error',
      from: { path: '^(src/vendor/shared|\\.\\./reviewer-core/src)/' },
      to: { path: `${HTTP}|${DRIZZLE}` },
    },
    {
      name: 'reviewer-core-sdk-only-in-llm',
      comment:
        'reviewer-core is pure: an LLM SDK may appear only in src/llm/ (the OpenRouterProvider exception). review/, output/, prompt, grounding stay SDK-free.',
      severity: 'error',
      from: { path: '^\\.\\./reviewer-core/src/', pathNot: '^\\.\\./reviewer-core/src/llm/' },
      to: { path: SDKS },
    },

    // ── Presentation (Fastify routes) ──
    {
      name: 'routes-no-persistence',
      comment:
        'routes.ts is transport only: getContext → service → status code. Move queries into the module repository and logic into the service.',
      severity: 'error',
      from: { path: '^src/modules/[^/]+/routes\\.ts$' },
      to: { path: `^src/db/|${DRIZZLE}` },
    },

    // ── Persistence (Drizzle) ──
    {
      name: 'drizzle-only-in-repositories',
      comment:
        'drizzle-orm and db/schema are imported only by repositories (modules/*/repository.ts, modules/*/repository/*), db/ and platform infrastructure.',
      severity: 'error',
      from: {
        path: '^src/',
        // routes.ts is covered (more specifically) by routes-no-persistence;
        // adapters are infrastructure and may persist (e.g. adapters/auth/local.ts).
        pathNot: `^src/(db|platform|adapters)/|^src/modules/[^/]+/(repository(\\.ts$|/)|routes\\.ts$)|^src/server\\.ts$|^src/app\\.ts$|${TESTS}`,
      },
      to: { path: `^src/db/schema|${DRIZZLE}` },
    },

    // ── External SDKs → adapters only ──
    {
      name: 'sdk-only-in-adapters',
      comment:
        'Third-party SDKs (GitHub, git, LLMs, ripgrep, ast-grep, tokenizers, graph libs) are wrapped by src/adapters/* behind a port from @devdigest/shared or the adapter module.',
      severity: 'error',
      from: { path: '^src/', pathNot: `^src/adapters/|^src/modules/repo-intel/pipeline/|${TESTS}` },
      to: { path: SDKS },
    },

    // ── Application services ──
    {
      name: 'services-no-http',
      comment:
        'Services, executors, helpers and repositories are framework-agnostic: no Fastify imports outside routes.ts / modules/index.ts / _shared/context.ts.',
      severity: 'error',
      from: {
        path: '^src/modules/',
        pathNot: `^src/modules/(index\\.ts|_shared/context\\.ts|[^/]+/routes\\.ts)$|${TESTS}`,
      },
      to: { path: HTTP },
    },
    {
      name: 'no-cross-module-internals',
      comment:
        "A module must not import another module's routes or repository. Shared repositories are reached through the container (container.agentsRepo, container.reviewRepo, container.repoIntel).",
      severity: 'error',
      from: { path: '^src/modules/([^/]+)/' },
      to: {
        path: '^src/modules/([^/]+)/(routes\\.ts|repository)',
        pathNot: '^src/modules/$1/',
      },
    },

    // ── Infrastructure ──
    {
      name: 'adapters-no-modules',
      comment:
        'Adapters implement ports; they must not depend on feature modules. Pass feature constants in through the constructor or move them to the adapter.',
      severity: 'error',
      from: { path: '^src/adapters/' },
      to: { path: '^src/modules/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^src/db/migrations/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.js', '.json'],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
