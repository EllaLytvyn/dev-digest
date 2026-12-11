# Development Plan: Безпечне структуроване логування збирання промпту
Статус: READY · Дата: 2026-12-08 · Slug: prompt-assembly-logging

## 1. Мета і definition of done
Кожен зібраний промпт для LLM має давати один структурований запис `event: 'prompt_assembly'`. Це стосується класифікатора intent і кожного виклику рев'ю: single-pass або кожного chunk у map-reduce. У записі є секції (`name`, `source`, `trust`, `chars`, `approxTokens`, `truncated`, `itemCount`), модель (`provider`/`model`), `correlationId` і `runId(s)`. Вмісту в записі немає за побудовою: reviewer-core віддає лише метадані, а сервер з allowlist проєктує їх у лог-запис. Verbose-режим додає тільки короткі fingerprint-и, шляхи файлів і розміри по елементах. Його можна ввімкнути лише локально (`NODE_ENV=development`, loopback `API_HOST`, порожній `API_ALLOWED_HOSTS`). В усіх інших випадках його відхилено з попередженням на старті. Новий код має пояснювальні коментарі: навіщо логується кожне поле, чому вміст не логується ніколи, як працює verbose-гейт.

| Вимога | Задачі |
|---|---|
| Структурований запис: назва секції, джерело, довжина (символи + оцінка токенів), обрана модель | T1, T3, T4, T5 |
| Correlation ID у кожному записі (рішення — §4) | T2, T4, T5 |
| Не логувати секрети, повний diff, вміст spec/conventions/skills/PR body | T1, T3, T4, T5 |
| Verbose-режим лише локально; на нелокальному деплої неможливий | T2, T3 |
| Навіть verbose: щонайбільше fingerprint / довжини / шляхи | T1, T3 |
| Запис `.env.example` | T2 |
| Тести: у лог-записі немає diff/секрету/spec; verbose відхилено поза local | T1, T2, T3, T4, T5 |
| Коментарі в коді (why кожного поля, why без вмісту, як працює гейт) | T1, T2, T3, T4, T5 |

## 2. Джерела
- Spec: — (у `server/specs/` і `reviewer-core/specs/` цієї фічі немає). Контекст: `docs/plans/intent-layer.md` §4 «Логування».
- AGENTS.md:
  - reviewer-core без I/O; єдиний side effect — інжектований `LLMProvider`; `INJECTION_GUARD` і `groundFindings()` не чіпати;
  - сервер: секрети лише через `SecretsProvider`, а не через config;
  - ESM-імпорти з `.js`;
  - `@devdigest/shared` не змінюється. Нові типи живуть у reviewer-core, і сервер уже імпортує `@devdigest/reviewer-core`;
  - unit-тести без `test/helpers/pg.ts`, а `*.it.test.ts` — лише для тестів з БД.
- Наявний код:
  - логування intent: `server/src/modules/intent/service.ts:124-130` (`IntentLog`, рядки `classifier call` / composition / savings / usage);
  - `ClassifierComposition`: `server/src/modules/intent/classifier.ts:66-80`;
  - збирання промпту рев'ю: `reviewer-core/src/prompt.ts:91-150`;
  - цикл LLM-викликів: `reviewer-core/src/review/run.ts:168-194`;
  - fan-out логер: `server/src/platform/run-logger.ts:50-53` (`event()` дзеркалить `data` у pino і публікує його в RunBus);
  - Fastify-логер: `server/src/app.ts:47-61`;
  - local-only хелпери: `server/src/platform/local-only.ts`;
  - env-конфіг: `server/src/platform/config.ts:15-46`.
- Upstream-референс `a542c48` для порівняння не відкривався (у planner немає shell). Implementer або рев'юер може переглянути його через `git show a542c48`, але не копіювати.

## 3. Задачі
| ID | Type | Depends-on | Можна паралельно з |
|---|---|---|---|
| T1 | core | — | T2 |
| T2 | backend | — | T1, T3 |
| T3 | backend | T1 | T2 |
| T4 | backend | T1, T2, T3 | — |
| T5 | backend | T1, T2, T3, T4 | — |
| T6 | backend + core | T1, T2, T4 | — |
| T7 | tests | T6 | — |

```mermaid
flowchart LR
  T1[T1 core: section metadata + onPromptAssembled] --> T3[T3 backend: prompt-log projection]
  T2[T2 backend: verbose gate + req id UUID + env] --> T4[T4 backend: intent records]
  T1 --> T4
  T3 --> T4
  T4 --> T5[T5 backend: review run records + correlation]
  T1 --> T5
  T2 --> T5
  T3 --> T5
```

### T1 · core · Метадані секцій промпту без вмісту + інжектований спостерігач
- Depends-on: —
- Owned paths: `reviewer-core/src/prompt-report.ts` (create) · `reviewer-core/src/prompt.ts` (modify) · `reviewer-core/src/review/run.ts` (modify) · `reviewer-core/src/index.ts` (modify) · `reviewer-core/test/prompt-report.test.ts` (create) · `reviewer-core/test/run.test.ts` (modify)
- Що зробити:
  - `prompt-report.ts` — чисті функції без імпортів SDK і `node:*`:
    - `PromptSectionMeta { name: string; source: string; trust: 'trusted'|'untrusted'; chars: number; approxTokens: number; truncated: boolean; itemCount: number; items?: { label: string; chars: number }[]; itemsTruncated?: boolean; fingerprint?: string }`. **Поля з вмістом немає за типом.**
    - `PromptAssemblyReport { model; mode: ReviewMode; chunk: { index; count; label }; sections: PromptSectionMeta[]; totalChars; approxTokens; tokenEstimate: 'chars/4' }`.
    - `estimateTokens(chars) = Math.ceil(chars/4)`. У коментарі пояснити, чому це оцінка: tokenizer є адаптером сервера, а в core його немає.
    - `fingerprint(text)` — FNV-1a 32-bit, 8 hex. Повертає `undefined`, якщо `text.length < 64`, бо короткий текст можна підібрати перебором. У коментарі вказати, що це **не криптографія**, а лише детектор «секція змінилась між запусками».
    - `describeSection({ name, source, trust, rendered, truncated?, items? })` → `PromptSectionMeta`. Не більше 50 items, далі `itemsTruncated: true`. `label` обрізати до 200 символів.
  - `prompt.ts`: `assemblePrompt` додатково повертає `sections: PromptSectionMeta[]` (поле в `AssembledPrompt` лише **додається**).
    - Порядок секцій збігається з рендером: `system` (agent, trusted) · `injection_guard` (reviewer-core, trusted) · `task` (caller, trusted) · `pr_description` (pr-author, untrusted, `truncated`, якщо >4000) · `skills` (skills, items `skill-<i>`) · `memory` · `repo_map` (repo-intel) · `specs` (project-context, items `spec-<i>`) · `callers` (repo-intel) · `intent` (intent-classifier) · `diff` (diff).
    - `chars` рахується по відрендереному блоку, тобто з заголовком `## …` і `<untrusted>`-обгорткою.
    - `messages` і `assembly` мають лишитися **байт-у-байт** такими, як зараз. Порожні секції в `sections` не потрапляють. `INJECTION_GUARD` не змінювати.
  - `run.ts`:
    - `ReviewInput.onPromptAssembled?: (r: PromptAssemblyReport) => void` викликається перед кожним `completeStructured` (`run.ts:180`).
    - Секції `diff` додати items `{ label: path, chars }`: у single-pass — по всіх `input.diff.files` (`sliceDiff(...).length`), у map-reduce — лише файл поточного chunk.
    - Обидва обчислення (items і report) виконувати **тільки коли спостерігач переданий**.
    - Виклик обгорнути в `try/catch`, що ковтає помилку, з коментарем: «логування ніколи не валить рев'ю».
    - Ні grounding, ні score не змінюються.
  - `index.ts`: експортувати `estimateTokens`, `fingerprint`, `describeSection` і типи `PromptSectionMeta`, `PromptAssemblyReport`.
  - Коментарі: шапка `prompt-report.ts` пояснює (1) навіщо кожне поле (бюджет токенів, діагностика обрізання, довіра секції), (2) чому вмісту немає в типі (diff, spec, skills, PR body можуть містити секрети й приватні дані), (3) що verbose вирішує сервер, а core лише рахує метадані.
- Skills to use: `onion-architecture` (purity) · `typescript-expert` · `security` · `zod` (типи поруч із `Review`; нової схеми не треба)
- INSIGHTS: `reviewer-core/INSIGHTS.md` · «Grounding caps a finding's span at MAX_FINDING_SPAN_LINES» — `grounding.ts` не чіпати, гейт лишається єдиним post-step.
- Acceptance:
  - [ ] Наявні `reviewer-core/test/prompt.test.ts`, `run.test.ts` і `server/test/prompt-structured.test.ts`, `server/test/prompt-callers.test.ts` зелені без змін.
  - [ ] `prompt-report.test.ts` «sections carry sizes, never content»: `assemblePrompt` з diff, що містить `+  stripeKey: "sk_live_xxx"`, spec `SPEC-SECRET-91`, skill `SKILL-BODY-55` і prDescription `PR-BODY-33`. Перевірити, що `JSON.stringify(sections)` не містить жодного з цих маркерів, а `names` у порядку рендеру дорівнює `['system','injection_guard','task','pr_description','skills','specs','diff']` для відповідного входу.
  - [ ] Там само: `sum(sections.chars) <= messages[0].content.length + messages[1].content.length`, а `pr_description.truncated === true` для тіла довжиною 5000.
  - [ ] Там само: `fingerprint('a'.repeat(63)) === undefined`; для 64+ символів результат відповідає `/^[0-9a-f]{8}$/` і детермінований.
  - [ ] `run.test.ts` «onPromptAssembled once per LLM call»: single-pass → 1 report (`chunk.count === 1`, `model` = `input.model`, секція `diff` має items із `src/config.ts`); `strategy:'map-reduce'` на 2-файловому diff → 2 reports.
  - [ ] `run.test.ts` «observer that throws does not fail the review»: outcome той самий, `grounding` не змінився.
  - [ ] `grep -nE "from '(node:|openai|pino)" reviewer-core/src/prompt-report.ts` нічого не знаходить.
- Нові тести: так — `prompt-report.test.ts` і 2 кейси в `run.test.ts`.
- Перевірка: `cd reviewer-core && npm test && npm run typecheck`

### T2 · backend · Verbose-гейт «лише локально», UUID request id, `.env.example`
- Depends-on: —
- Owned paths: `server/src/platform/local-only.ts` (modify) · `server/src/platform/config.ts` (modify) · `server/src/app.ts` (modify) · `server/.env.example` (modify) · `server/test/local-only.test.ts` (modify)
- Що зробити:
  - `local-only.ts`: чиста `promptLogVerboseRefusal({ nodeEnv, apiHost, extraAllowedHosts }): string | null`. Повертає `null` (дозволено) лише якщо виконано все разом:
    - `nodeEnv === 'development'`;
    - `hostnameOf(apiHost)` ∈ `{'127.0.0.1','::1','localhost'}`;
    - `extraAllowedHosts.length === 0`.
    Інакше повертає причину (`'NODE_ENV is not development'`, `'API_HOST is not loopback'`, `'API_ALLOWED_HOSTS is set'`). У коментарі пояснити, чому всі три умови: API без автентифікації, а нелокальний bind або проксі означає чужі логи і чужі очі.
  - `config.ts`:
    - `PROMPT_LOG_VERBOSE` з тим самим `''→undefined` preprocess, що в `LOG_LEVEL` (`config.ts:42-45`), `z.enum(['true','false']).optional()`;
    - `AppConfig.promptLog: { verbose: boolean; refused: string | null }`, де `verbose = requested && refusal === null`, `refused = requested ? refusal : null`;
    - extra hosts рахувати з `parsed.API_ALLOWED_HOSTS` до злиття з дефолтними. **Fail-closed:** відмова не валить старт, а примусово ставить `verbose=false`.
  - `app.ts`:
    - `genReqId: () => randomUUID()` (`node:crypto`), бо дефолтний `req-1, req-2…` скидається при рестарті й колізує між запусками. **`requestIdHeader` не вмикати**: клієнт не повинен підставляти власний id (spoofing / log injection). Пояснити це в коментарі.
    - На старті: `config.promptLog.refused` → `app.log.warn({ reason }, 'PROMPT_LOG_VERBOSE ignored — verbose prompt logging is local-only')`; `verbose` → `app.log.info('prompt logging: verbose (local only) — lengths, paths, fingerprints; never content')`.
  - `.env.example`: після `LOG_LEVEL=` додати блок-коментар і `PROMPT_LOG_VERBOSE=false`. Коментар пояснює: працює лише з `NODE_ENV=development`, loopback `API_HOST` і порожнім `API_ALLOWED_HOSTS`, інакше ігнорується з попередженням; навіть verbose ніколи не пише вміст промпту.
- Skills to use: `security` · `zod` · `fastify-best-practices` (logging, genReqId) · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md`:
  - «server typecheck does not cover test/ and scripts/» — тести справді запустити;
  - «Fire-and-forget promises must be marked `void`» — `pnpm lint` має лишитися зеленим.
- Acceptance:
  - [ ] `local-only.test.ts` «verbose prompt logging is local-only» (`it.each`): `{development,'127.0.0.1',[]}` → `null`; `{development,'::1',[]}` → `null`; `{production,'127.0.0.1',[]}`, `{test,'127.0.0.1',[]}`, `{development,'0.0.0.0',[]}`, `{development,'127.0.0.1',['devbox.local']}` → непорожня причина.
  - [ ] Там само, `loadConfig`: `PROMPT_LOG_VERBOSE:'true', NODE_ENV:'production'` → `promptLog.verbose === false` і `promptLog.refused` непорожній; `'true'` + `development` + дефолтний host → `verbose === true`; `''` → `verbose === false, refused === null`.
  - [ ] Там само (`app.inject`): два запити на `/health` мають різні `req.id`, обидва відповідають UUID-regex. Перевіряти через тимчасовий `onResponse`-хук у тесті або `app.inject` + `reply.request.id`. Заголовок `request-id: evil` не стає `req.id`.
  - [ ] `grep -n "PROMPT_LOG_VERBOSE=false" server/.env.example` знаходить рядок.
  - [ ] `cd server && pnpm lint` зелений.
- Нові тести: так — розширення `local-only.test.ts`.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T3 · backend · Проєкція у лог-запис з allowlist (єдина точка гейта)
- Depends-on: T1 (типи `PromptSectionMeta`, `PromptAssemblyReport`)
- Owned paths: `server/src/platform/prompt-log.ts` (create) · `server/test/prompt-log.test.ts` (create)
- Що зробити: чистий модуль без pino і Fastify, за зразком `platform/run-logger.ts`.
  - `PromptLogRecord`:
    - `event: 'prompt_assembly'`;
    - `component: 'review' | 'intent'`;
    - `correlationId: string | null`;
    - `runId?`;
    - `provider`, `model`;
    - `mode?`, `chunk?`;
    - `sections: { name, source, trust, chars, approxTokens, truncated, itemCount, items?, itemsTruncated?, fingerprint? }[]`;
    - `totalChars`, `approxTokens`, `tokenEstimate`;
    - `detail: 'basic' | 'verbose'`.
  - `toPromptLogRecord(input, ctx, { verbose })`:
    - будує **новий** об'єкт лише з полів allowlist (жодного spread вхідних об'єктів);
    - у basic відкидає `items`, `itemsTruncated`, `fingerprint`;
    - рядкові поля (`source`, `name`, `items[].label`, `chunk.label`) обрізає до 200 символів.
  - `formatPromptLogLine(record)` → `prompt assembly [review] — 7 sections · 12 345 ch · ~3 087 tok (chars/4) · openai/gpt-4.1 · chunk 1/1`. Це рядок для Live Log, теж без вмісту.
  - Коментарі: чому allowlist, а не redaction (нове поле не протече «саме»); чому verbose додає лише fingerprint, шляхи й розміри; що гейт `verbose` вирішує `config.promptLog`, а не виклик.
- Skills to use: `security` · `onion-architecture` (platform-хелпер без I/O) · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «Layer boundaries are CI-checked with a shrink-only baseline» — `platform/prompt-log.ts` імпортує лише типи з `@devdigest/reviewer-core`, baseline не росте.
- Acceptance:
  - [ ] `prompt-log.test.ts` «basic drops verbose-only fields»: зі звіту з fingerprint і items → у записі немає ключів `fingerprint` / `items`; `detail === 'basic'`.
  - [ ] «verbose keeps paths, sizes, fingerprints only»: `items[0]` дорівнює `{ label: 'src/config.ts', chars: N }`, `fingerprint` відповідає `/^[0-9a-f]{8}$/`.
  - [ ] «unknown keys are not copied»: вхід з підкинутим полем `content: 'sk_live_xxx'` (на секції та на корені) → `JSON.stringify(record)` не містить `sk_live_xxx` і в `basic`, і в `verbose`.
  - [ ] «labels are capped»: label довжиною 1000 → ≤200 символів у записі.
  - [ ] `formatPromptLogLine` містить `[review]`, модель і `chars/4`.
- Нові тести: так.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known`

### T4 · backend · Структурований запис для класифікатора intent
- Depends-on: T1 (`describeSection`), T2 (`config.promptLog`), T3 (`toPromptLogRecord`)
- Owned paths: `server/src/modules/intent/classifier.ts` (modify) · `server/src/modules/intent/service.ts` (modify) · `server/src/modules/intent/factory.ts` (modify) · `server/src/modules/intent/routes.ts` (modify) · `server/test/intent-prompt-log.test.ts` (create)
- Що зробити:
  - `classifier.ts`: `buildClassifierInput` додатково повертає `sections: PromptSectionMeta[]` через `describeSection`. Наявні `messages` і `composition` не змінюються.
    - Секції: `system` (intent-classifier, trusted) · `pr_title` (pr-author) · `pr_description` (pr-author, `truncated` = `bodyTruncated`; немає, коли тіло пішло як inline plan) · `plan` (items `inline` / `<path>` з chars; source `plan`) · `issues` (items `#N`) · `changed_files` (source `diff-skeleton`, `itemCount = files`, items = шляхи).
    - `chars` рахується по відрендерених блоках, як у T1.
  - `service.ts`:
    - `IntentLog` розширити до `info(msg: string, data?: unknown): void`. `RunLogger.info` підходить як є.
    - До `IntentServiceDeps` додати `promptLogVerbose: boolean` (вузька залежність, а не Container).
    - `getOrCompute` / `recompute` / `computeForRun` отримують необов'язковий `ctx: { correlationId?: string }`.
    - У `compute()` після рядка `classifier call` (`service.ts:124`) викликати `log.info(formatPromptLogLine(rec), rec)`, де `rec = toPromptLogRecord({ component:'intent', provider, model, sections, totalChars }, { correlationId }, { verbose })`.
    - Наявні текстові рядки (composition, savings, usage) лишити.
  - `factory.ts`: `promptLogVerbose: container.config.promptLog?.verbose === true`. Захисне `?.` потрібне тестам, які збирають config частково.
  - `routes.ts`: `{ info: (m, d) => (d === undefined ? req.log.info(m) : req.log.info(d, m)) }` і `{ correlationId: req.id }` в обох маршрутах.
  - Коментарі: чому логуються джерела (шляхи plan, номери issue) і чому не логуються тіла; чому `correlationId` тут дорівнює `req.id`.
- Skills to use: `onion-architecture` · `security` · `fastify-best-practices` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md`:
  - «New services get narrow deps, not the Container» — додати `promptLogVerbose: boolean`, а не `config`;
  - «Layer boundaries are CI-checked…» — сервіс не імпортує Fastify;
  - «server typecheck does not cover test/» — тест запустити.
- Acceptance:
  - [ ] `intent-prompt-log.test.ts` (unit, `IntentService` з фейковими deps і `MockLLMProvider`): body `PR-BODY-33` з `## Implementation plan`, лінкований план `docs/plans/x.md` з вмістом `PLAN-MARKER-42`, issue з body `ISSUE-BODY-12`, diff з `sk_live_xxx`. Перевірити, що sink отримав рівно один `data.event === 'prompt_assembly'` з `component:'intent'`, `correlationId:'corr-1'`, `model` = результат `resolveModel`, `sections.map(s=>s.name)` містить `plan` і `changed_files`, а `JSON.stringify(data)` не містить `PR-BODY-33`, `PLAN-MARKER-42`, `ISSUE-BODY-12`, `sk_live_xxx`.
  - [ ] Там само, `promptLogVerbose:false` → немає `fingerprint` / `items`; `true` → секція `plan` має item з label `docs/plans/x.md`, а маркерів у записі однаково немає.
  - [ ] Там само «stored intent → no prompt record»: при наявному `getIntent` записів `prompt_assembly` 0.
  - [ ] `pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known` → 0 нових порушень.
- Нові тести: так.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T5 · backend · Записи збирання промпту рев'ю + correlation у фоновому run
- Depends-on: T1, T2, T3, T4 (нова сигнатура `computeForRun(…, ctx)`)
- Owned paths: `server/src/modules/reviews/run-executor.ts` (modify) · `server/src/modules/reviews/service.ts` (modify) · `server/src/modules/reviews/routes.ts` (modify) · `server/test/reviews.it.test.ts` (modify)
- Що зробити:
  - `routes.ts:37-42`: передати `req.id` п'ятим аргументом у `service.runReview(…, req.log, req.id)`.
  - `service.ts:103-135`: `runReview(…, logger?, correlationId?)` прокидає його в `executeRuns(…, logger, correlationId)`.
  - `run-executor.ts`:
    - `executeRuns(…, logger?, correlationId?)`;
    - передати `{ correlationId }` у `computeForRun` (`:111`) і далі в `runOneAgent`;
    - у `reviewPullRequest({...})` (`:234`) додати `onPromptAssembled: (r) => { const rec = toPromptLogRecord({ component:'review', provider: agent.provider, ...r }, { correlationId: correlationId ?? null, runId }, { verbose: this.container.config.promptLog?.verbose === true }); runLog.info(formatPromptLogLine(rec), rec); }`.
    - `runLog` тут уже звужений до цього run (`:164`). Через нього запис іде в Live Log (лише `msg`, `data` при збереженні trace відкидається) і в pino з `prId`, `agent`, `runIds`, а pino-child `req.log` додає ще й `reqId`.
  - Коментар біля `onPromptAssembled` пояснює рішення про correlation (§4) і те, що `data` іде в SSE, тому в ньому лише метадані.
  - Коментар `:199-202` про вимкнені скіли не змінювати.
- Skills to use: `onion-architecture` · `fastify-best-practices` · `security` · `typescript-expert` · `drizzle-orm-patterns` (лише для читання фікстур it-тесту)
- INSIGHTS: `server/INSIGHTS.md`:
  - «Review runs bypass JobRunner and run agents sequentially» — run живе довше за request, тому `correlationId` передавати явно, а не брати з request-контексту;
  - «RunBus never evicts the cancel flag…» / retention — у it-тесті читати `runBus.buffer(runId)` одразу після завершення (буфер живе ≥10 хв);
  - «Reviewing the seeded PR #482 always returns 0 findings» — для ручної перевірки заповнити `pr_files.patch`;
  - «Fire-and-forget promises must be marked `void`» — `void this.executor.executeRuns(...)` лишається.
- Acceptance:
  - [ ] `reviews.it.test.ts` «prompt assembly is logged without content»: POST `/pulls/:id/review` → дочекатися run (`waitForPrRuns`). У `app.container.runBus.buffer(runId)` є рівно 1 подія з `data.event === 'prompt_assembly'` і `component:'review'` (single-pass). Для неї: `data.runId === runId`; `data.correlationId` відповідає UUID-regex; `data.model` = модель агента; `sections` містить `system` і `diff`. `JSON.stringify(data)` не містить `sk_live_xxx`, `stripeKey`, `Closes #471` і ключа `fingerprint` (у test-env verbose вимкнено).
  - [ ] Там само «one correlation id per click»: для запуску з 2 агентами обидві події `prompt_assembly` мають однаковий `correlationId`, але різні `runId`.
  - [ ] Наявні кейси `reviews.it.test.ts` зелені без змін фікстур.
  - [ ] `pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known` → 0 нових; `pnpm lint` зелений.
- Нові тести: так — 2 кейси в `reviews.it.test.ts`.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm exec vitest run .it.test`

### T6 · backend + core · Виправлення після plan-verifier і architecture-reviewer
- Depends-on: T1, T2, T4
- Owned paths: `reviewer-core/src/prompt-report.ts` (modify) · `reviewer-core/src/prompt.ts` (modify) · `reviewer-core/test/prompt-report.test.ts` (modify) · `server/src/modules/intent/classifier.ts` (modify) · `server/src/modules/intent/service.ts` (modify) · `server/src/app.ts` (modify)
- Що зробити:
  - **Поріг fingerprint рахувати по вмісту, а не по обгортці.** Зараз `describeSection` міряє `rendered` разом із заголовком і `<untrusted>` (~55 символів), тому короткий `pr_title` отримує fingerprint і його можна підібрати перебором. Додати в `describeSection` параметр `contentChars?: number` (довжина самого вмісту; дефолт — `rendered.length`, коли обгортки немає) і видавати fingerprint лише коли `contentChars >= MIN_FINGERPRINT_CHARS`. Передати `contentChars` в усіх викликах, де `rendered` має обгортку або заголовок (`prompt.ts`, `classifier.ts`). `chars` / `approxTokens` і далі рахуються по `rendered`. `contentChars` у метадані не копіюється.
  - **Помилка логування не валить Intent.** У `IntentService.compute` обгорнути побудову й запис `prompt_assembly` (`toPromptLogRecord` + `log.info(formatPromptLogLine(rec), rec)`) у `try/catch`, як це вже зроблено для спостерігача в `reviewer-core/src/review/run.ts`. Текст помилки не логувати.
  - **Часткова конфігурація.** `app.ts`: `config.promptLog?.refused` / `config.promptLog?.verbose`, як у `intent/factory.ts` і `run-executor.ts`.
  - Коментарі пояснюють, чому поріг рахується по вмісту і чому помилка логування ковтається.
- Skills to use: `security` · `onion-architecture` · `typescript-expert`
- Acceptance:
  - [ ] `prompt-report.test.ts`: секція з вмістом 10 символів в обгортці, що разом довша за 64, не має `fingerprint`; з вмістом 64+ — має. У `assemblePrompt` секція `pr_description` з коротким описом не має `fingerprint`.
  - [ ] `messages`, які повертають `assemblePrompt` і `buildClassifierInput`, не змінилися (наявні тести зелені без правок очікувань).
  - [ ] `grep -nE "config\.promptLog\." server/src/app.ts` нічого не знаходить.
- Нові тести: так — кейс fingerprint у `prompt-report.test.ts`. Решту тестів пише T7.
- Перевірка: `cd reviewer-core && npm test && npm run typecheck`; `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm lint`

### T7 · tests · Покриття старту і маршрутів Intent (виконує `test-writer`)
- Depends-on: T6
- Owned paths: `server/test/intent-prompt-log.test.ts` (modify) · `server/test/prompt-log-startup.test.ts` (create) · `server/test/intent-routes-prompt-log.test.ts` (create)
- Acceptance:
  - [ ] На старті з `PROMPT_LOG_VERBOSE=true` поза local пишеться рівно один `warn` із причиною; при дозволеному verbose — `info`; коли змінна не задана — нічого.
  - [ ] `buildApp` з конфігурацією без `promptLog` не падає.
  - [ ] Логер, що кидає помилку на записі `prompt_assembly`, не ламає `recompute`: Intent повертається і зберігається.
  - [ ] Маршрути `GET /pulls/:id/intent` і `POST /pulls/:id/intent/recompute` пишуть `prompt_assembly` з `correlationId`, що дорівнює `req.id` цього запиту.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

## 4. Контракти й схема БД
- `@devdigest/shared`: **без змін**. Нові типи (`PromptSectionMeta`, `PromptAssemblyReport`) додаються в reviewer-core (T1), а `PromptLogRecord` — у `server/src/platform/prompt-log.ts` (T3). Клієнт їх не споживає.
- Схема БД і міграції: без змін. `run_traces.log` зберігає лише `msg`, тож рядок `formatPromptLogLine` теж не містить вмісту.
- **Рішення про correlation ID: обидва id, з різними ролями.**
  - `correlationId` = Fastify `req.id` (UUID після T2) запиту, який запустив роботу: `POST /pulls/:id/review` або `GET|POST /pulls/:id/intent…`. Один клік «Run review» дає 1 виклик класифікатора і N промптів агентів у N run-ах, і лише request id об'єднує їх усі. У маршрутів intent run-у немає взагалі.
  - `runId` = `agent_runs.id`. Це тривкий ключ (БД, `run_traces`, UI, SSE), за яким із trace drawer можна знайти рядки в stdout. `req.id` ніде не зберігається.
  - Run виконується у фоні після відповіді (`service.ts:133`), тому `correlationId` передається явно параметром. Pino-child `req.log` додатково ставить `reqId` на кожен рядок.
- Verbose-гейт: `PROMPT_LOG_VERBOSE=true` діє лише за `NODE_ENV=development` + loopback `API_HOST` + порожнього `API_ALLOWED_HOSTS`. Інакше `verbose=false` і на старті пишеться warn (fail-closed, без падіння).

## 5. Поза межами
- Зміна вмісту `run_traces.prompt_assembly` (там лежить повний user-промпт разом із diff — це БД/API, а не логи).
- pino `redact` для заголовків: дефолтний серіалізатор Fastify заголовків не логує.
- UI-відображення записів (Trace drawer), документація в `server/README.md` (env-таблиця) — це робота `doc-writer` після реалізації.
- Точний підрахунок токенів tiktoken-ом для кожної секції (є лише оцінка chars/4).
- Логування інших LLM-викликів: conventions extractor, embeddings.

## 6. Ризики й відкриті питання
- **Відкрите (дефолт обрано):** відмова verbose поза local — warn + примусово `basic`, а не падіння старту. Якщо потрібен жорсткий fail-fast, достатньо замінити це в T2 на `throw` у `loadConfig`.
- **Відкрите (дефолт обрано):** у `test`-середовищі verbose вимкнено так само, як у production. Тести verbose перевіряють проєкцію напряму (T3, T4).
- FNV-1a fingerprint не є криптографічним. Для секцій <64 символів він не видається, щоб короткий текст не можна було підібрати. Колізії допустимі, бо це лише «змінилось / не змінилось».
- `data` подій RunLogger іде в SSE до браузера (`sse.ts:67`). Запис без вмісту, тож це безпечно, але будь-яке майбутнє поле має проходити allowlist T3.
- `items` у секції `diff` логують шляхи файлів. Вимога прямо дозволяє шляхи; обмеження — 50 шт. і 200 символів на label.
- Знайдено поза межами: тестів intent-layer, перелічених у `docs/plans/intent-layer.md` (`intent-service.test.ts`, `intent-classifier.test.ts`, `intent-references.test.ts`, `intent.it.test.ts`), у `server/test/` немає. Варто доробити окремо через `test-writer`.
- Знайдено поза межами: `runLog.step` пише `(err as Error).message` провайдерів у Live Log і stdout (`run-logger.ts:88`). Чи не потрапляють туди фрагменти запитів, не перевірялось.
- Upstream `a542c48` не порівнювався (немає shell у planner).

## 7. Нотатки для рев'юерів
- Архітектура:
  - найімовірніше місце зсуву — T1: `prompt-report.ts` не має імпортувати `node:*`, SDK чи pino, а `messages` мають лишитися байт-у-байт старими;
  - T4: `IntentService` отримує `promptLogVerbose: boolean`, а не `Container` / `AppConfig`;
  - T3: `platform/prompt-log.ts` — чистий хелпер, імпортує лише типи з reviewer-core;
  - baseline depcruise не росте.
- Безпека:
  - PR body, diff, spec, skills, issue, plan — недовірені дані, і жодне з них не повинно потрапити в `data`/`msg`. Перевіряти allowlist у `toPromptLogRecord` (без spread);
  - гейт `promptLogVerboseRefusal` має бути fail-closed;
  - `requestIdHeader` не ввімкнено (id не підробляється клієнтом);
  - секрети не читаються з config (`SecretsProvider` без змін).
