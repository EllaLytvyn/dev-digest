# Development Plan: PR Overview — PR Brief, Intent і Blast Radius на вкладці Overview
Статус: PARTIAL · Дата: 2026-12-11 · Slug: pr-overview · Гілка: `feat/pr-overview`

> **Виконано спрощено (рішення користувача 2026-12-11):** лише Intent без автообчислення і Blast Radius, через наявний контракт `BlastRadius`, без нових схем у shared. PR Brief (T4, `BriefCard` з T7) відкладено.

> **Потрібне підтвердження користувача перед запуском T1/T2:** додаємо 4 нові схеми в `@devdigest/shared` (точний текст — §4). Існуючі контракти не змінюються, міграцій і нових залежностей немає.

## 1. Мета і definition of done
Вкладка Overview показує зверху вниз: картку «PR BRIEF» (ризик, заголовок, короткий підсумок, Run Review), дві
рівні колонки «INTENT» і «BLAST RADIUS», далі наявну секцію Description. Brief пише модель при першому
відкритті й далі віддається з БД; Intent більше не рахується від відкриття сторінки; Blast Radius — лише список.

| Вимога | Задачі |
|---|---|
| PR Brief: бейдж High/Medium/Low, заголовок, підсумок на 2 рядки, icon-only refresh | T4, T7 |
| «Review not run yet» + «Run Review ▾» (`kind="secondary"`), колбеки як у `PrDetailHeader`; текст ховається, коли рев'ю вже є | T7 |
| Brief: модель при першому відкритті → `pr_brief` → далі з БД; refresh перераховує | T4, T2 |
| Вхід моделі: title, body, шляхи з +/-, blast radius; ніколи код чи диф | T4 |
| Два одночасні перші відкриття = один виклик моделі; помилка не зберігається; без тихого авторетраю | T4 (сервер), T2 (клієнт) |
| Intent НЕ рахується від GET; лише «Run Intent» або запуск рев'ю | T5, T2, T6 |
| Blast: підсумковий рядок, список, розгортання рядка до callers; чесний стан «не проіндексовано» | T3, T6 |
| Обмежене число ніколи не показується як точне; промпти рев'ю не змінюються | T3 |
| Секція Description залишається, нижче колонок | T7 |
| Картки незалежні: власні skeleton / error / retry; відсутній API-ключ не ламає решту | T2, T6, T7 |
| У логах немає вмісту PR | T4 |
| Тести: unit + it-тест на кожен новий роут; RTL на кожну картку | T3, T4, T5, T6, T7 |

## 2. Джерела
- Spec: — (вимоги й рішення користувача — із завдання).
- Зразки: `server/src/modules/intent/*` (фабрика, сервіс, prompt-лог), `server/src/modules/smart-diff/*` (вузькі deps), `docs/plans/smart-diff.md`.
- AGENTS.md rules:
  - root: `@devdigest/shared` — дві копії, редагувати однаково; ESM-імпорти з `.js`; pnpm 10.
  - server: модуль = плагін + 1 рядок у `src/modules/index.ts`; Zod-схеми роутів зі shared; тест із `test/helpers/pg.ts` = `*.it.test.ts`.
  - client: API лише через `src/lib/api.ts`; типи зі shared; `components/` і `lib/` не імпортують з `app/`.

### Факти, знайдені під час планування
- `repoIntel.getBlastRadius` зараз **не викликає жоден код** у `server/src`, лише тест фасаду; промпти рев'ю беруть callers із `getCallerSignatures`. Тож розширення `getBlastRadius` не змінює промптів.
- Зріз `slice(0, MAX_CALLERS_PER_SYMBOL)` (`repo-intel/service.ts:386`) обрізає **всі** callers PR до 20, а не 20 на символ. «20 callers» на скриншоті збігається саме з цим лімітом: справжнє число в UI може бути більшим.
- `getResolvedCallers` (`repo-intel/repository.ts:526`) фільтрує за `decl_file`, але не повертає його — тому однойменні символи з двох файлів зараз не розрізнити.
- При статусі індексу `partial` граф може бути не побудований (`pipeline/full.ts:207-209`): `decl_file`/`file_rank` порожні й callers = 0, хоча насправді вони є.

### Рішення за замовчуванням (прийняті планом)
1. **«Немає intent» = `200 null`**, не 404. `GET /pulls/:id/intent` має `response: { 200: PrIntentRecord.nullable() }`. Причина: відсутній intent — нормальний стан, а 404 вже означає «PR не знайдено», ставить запит React Query в error і спричиняє зайвий retry. `null` — валідні дані для React Query. Контракт `PrIntentRecord` не змінюється.
2. **`GET /pulls/:id/brief` = get-or-compute** (як раніше intent): одна дія на клієнті, без POST з `useEffect`. Захист від подвійної оплати — на сервері (п. 3) і в налаштуваннях запиту (п. 4).
3. **Single-flight на PR**: `Map<prId, Promise>` в екземплярі `BriefService` (один на застосунок). Запит, що прийшов під час обчислення, у т. ч. recompute, чекає той самий promise; запис видаляється у `finally`. Усередині польоту, створеного з GET, збережений brief перечитується ще раз перед викликом моделі.
4. Клієнтський запит brief: `retry: false`, `staleTime: Infinity`, `retryOnMount: false`, `refetchOnReconnect: false`. Після помилки новий платний виклик — лише за кліком «Retry».
5. **Помилки карток показуються лише в картках**: запити brief/blast/intent мають `meta: { inlineError: true }`, а `QueryCache.onError` у `lib/providers.tsx` такі не тостить. Помилки мутацій (Recompute, Run Intent) тостяться глобально, як і зараз; старі дані на екрані лишаються.
6. **Неіндексований репозиторій**: роут blast не запускає повільний ripgrep-fallback; віддає `index_status: "not_indexed"`, UI показує текст без нулів. При `partial` числа показуються з приміткою «may be incomplete».
7. **Лічильники callers — точні**: blast-модуль просить фасад без ліміту. Одиниця = унікальна пара (файл, охоплюючий символ) на змінений символ, як у фасаді зараз. Список callers на символ у відповіді обрізано до 50, але `caller_count` точний, і UI показує «+N more».
8. Новий контракт blast замість `BlastRadius`: той не вміє «не проіндексовано», точний лічильник поруч з обрізаним списком і файл символу в `downstream[]` (однойменні символи). Нова схема складається з наявних `ChangedSymbol` і `BlastCaller`.
9. **Ліміти довжини відповіді моделі**: промпт просить headline ≤ 140 і summary ≤ 400 символів; Zod-схема моделі перевіряє жорстку межу (300 / 1000) через `.refine` (не `.max`, щоб `maxLength` не потрапив у strict JSON Schema провайдера); потім код обрізає до 140 / 400 по межі слова.
10. У `pr_brief.json` зберігається рівно `PrBriefSummary`. Рядок, що не проходить схему, вважається відсутнім.
11. `warnMerged` у другому Run Review — той самий вираз, що в `PrDetailHeader.tsx:95`.

## 3. Задачі
| ID | Type | Depends-on | Можна паралельно з |
|---|---|---|---|
| T1 | backend | — | T2, T5 |
| T2 | ui | — | T1, T3, T4, T5 |
| T3 | backend | T1 | T2, T5, T6 |
| T4 | backend | T3 | T2, T5, T6, T7 |
| T5 | backend | — | T1, T2, T3, T4, T6, T7 |
| T6 | ui | T2 | T1, T3, T4, T5 |
| T7 | ui | T6 | T3, T4, T5 |

```mermaid
flowchart LR
  T1[T1 backend: contracts, server copy] --> T3[T3 backend: blast route]
  T3 --> T4[T4 backend: brief route]
  T5[T5 backend: intent GET is read-only]
  T2[T2 ui: contracts, client copy, hooks, strings] --> T6[T6 ui: Intent and Blast cards]
  T6 --> T7[T7 ui: Brief card, layout, page]
```

Ручна перевірка в браузері — після T4, T5 і T7 (див. T7).

### T1 · backend · Нові контракти (серверна копія shared)
- Depends-on: —
- Owned paths: `server/src/vendor/shared/contracts/review-api.ts` (modify) · `server/test/contracts.test.ts` (modify)
- Що зробити: додати в кінець `review-api.ts` блок із §4 дослівно й розширити рядок імпорту з `./brief.js`. Більше нічого у `vendor/shared` не чіпати. У `contracts.test.ts` додати `it('PrBriefRecord / PrBlastRecord')`: валідні зразки проходять; `risk_level: 'critical'` і `index_status: 'degraded'` відхиляються.
- Skills to use: `zod` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «@devdigest/shared copies still drift; no CI sync check» — обидві копії редагувати однаково. · «server typecheck does not cover test/ and scripts/» — тест перевіряти запуском.
- Acceptance:
  - [ ] `pnpm exec vitest run test/contracts.test.ts` — зелений, з новим кейсом.
  - [ ] `git diff --stat -- src/vendor/shared` — лише `contracts/review-api.ts`; у дифі єдиний змінений рядок — імпорт, решта додані.
- Нові тести: так — кейс у `contracts.test.ts`
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T2 · ui · Клієнтська копія контрактів, хуки, ключі, рядки
- Depends-on: —
- Owned paths: `client/src/vendor/shared/contracts/review-api.ts` (modify) · `client/src/lib/hooks/keys.ts` (modify) · `client/src/lib/hooks/brief.ts` (create) · `client/src/lib/hooks/blast.ts` (create) · `client/src/lib/hooks/intent.ts` (modify) · `client/src/lib/hooks/brief.test.tsx` (create) · `client/src/lib/providers.tsx` (modify) · `client/messages/en/brief.json` (modify) · `client/messages/en/blast.json` (modify) · `client/messages/en/intent.json` (modify)
- Що зробити:
  - `review-api.ts` — блок із §4, ідентично T1.
  - `keys.ts`: `brief: (prId) => ["brief", prId]`, `blast: (prId) => ["blast", prId]`.
  - `hooks/brief.ts` за зразком `hooks/intent.ts`: `useBrief(prId)` → `GET /pulls/:id/brief` з опціями з §2 п. 4 і `meta: { inlineError: true }`; `useRecomputeBrief(prId)` → `POST /pulls/:id/brief/recompute`, `onSuccess` → `setQueryData`.
  - `hooks/blast.ts`: `usePrBlast(prId)` → `GET /pulls/:id/blast`, `meta: { inlineError: true }`.
  - `hooks/intent.ts`: тип `PrIntentRecord | null`, той самий `meta`; виправити коментар «computed on first read» (GET більше не рахує).
  - `providers.tsx`: `QueryCache.onError: (err, query)` — вийти, якщо `query.meta?.inlineError === true`. `MutationCache` не чіпати.
  - Рядки (існуючі ключі не видаляти):
    - `brief.json`: `title` «PR BRIEF», `risk.high|medium|low` «High Risk» / «Medium Risk» / «Low Risk», `refresh` «Recompute brief», `loading` «Writing the brief…», `errorTitle` «Couldn't write the brief», `errorBody` «The model call failed. Nothing was saved.», `notReviewed` «Review not run yet».
    - `blast.json`: `title` «BLAST RADIUS», `loading`, `errorTitle` «Couldn't load the blast radius», `symbolsStat` / `callersStat` / `endpointsStat` (ICU plural: `{count, plural, one {# symbol} other {# symbols}}` тощо), `callerCount` → ICU plural, `moreCallers` «+{count} more», `notIndexedTitle` «Repository not indexed yet», `notIndexedBody` «Blast radius needs the code index. Clone and index the repository, then reopen this tab.», `partialIndex` «The index is partial, so these counts may be incomplete.», `empty` «No indexed symbols in the changed files.», `expand` «Show callers of {name}», `collapse` «Hide callers of {name}».
    - `intent.json`: `emptyTitle` «Intent not yet analysed», `emptyBody` «Run review agents to analyse the intent and scope of this pull request.», `run` «Run Intent».
  - `brief.test.tsx` (`renderHook`, замоканий `fetch`): (1) відповідь 500 → рівно **один** виклик `fetch`, навіть коли `QueryClient` має `retry: 1`, і розмонтування + повторний маунт не додає другого; `refetch()` додає; (2) успішний recompute замінює дані в кеші.
- Skills to use: `zod` · `typescript-expert` · `react-best-practices` · `react-testing-library` · `frontend-ui-architecture`
- INSIGHTS: `client/INSIGHTS.md` · «@devdigest/shared is two hand-synced copies» — текст ідентичний T1. · «Runtime imports from @devdigest/shared break the Next build» — лише `import type`. · «React Query keys only through queryKeys; no hooks barrel» — нові ключі у фабриці, хуки з доменних файлів. · «Mutation errors are already toasted globally» — без власних тостів.
- Acceptance:
  - [ ] `pnpm exec vitest run src/lib/hooks/brief.test.tsx` — зелений, обидва сценарії.
  - [ ] `diff server/src/vendor/shared/contracts/review-api.ts client/src/vendor/shared/contracts/review-api.ts` (з кореня, після T1) — порожньо.
  - [ ] Усі три JSON парсяться; `pnpm test && pnpm typecheck && pnpm lint` — зелені.
- Нові тести: так — `brief.test.tsx`
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint`

### T3 · backend · `GET /pulls/:id/blast` (фасад без ліміту + модуль `blast`)
- Depends-on: T1
- Owned paths: `server/src/modules/repo-intel/types.ts` (modify) · `server/src/modules/repo-intel/service.ts` (modify) · `server/src/modules/repo-intel/repository.ts` (modify) · `server/src/modules/blast/constants.ts` (create) · `server/src/modules/blast/helpers.ts` (create) · `server/src/modules/blast/service.ts` (create) · `server/src/modules/blast/factory.ts` (create) · `server/src/modules/blast/routes.ts` (create) · `server/src/modules/index.ts` (modify) · `server/test/repo-intel-blast.test.ts` (create) · `server/test/blast-service.test.ts` (create) · `server/test/blast.it.test.ts` (create)
- Що зробити:
  - Фасад, лише додавання: `getBlastRadius(repoId, changedFiles, opts?: { indexedOnly?: boolean; callerLimit?: number | null })`. `callerLimit` за замовчуванням `MAX_CALLERS_PER_SYMBOL` (як зараз), `null` = без зрізу. `indexedOnly: true` і немає придатного індексу або прапор вимкнено → одразу degraded-порожній результат, **до** `codeIndex`. `BlastCallerRow.declFile?: string` (лише persistent-шлях): додати `declFile` у `select` `getResolvedCallers` і `ResolvedCallerRow`, а також у ключ дедуплікації (`service.ts:361`). `getCallerSignatures` не чіпати.
  - `helpers.ts` (чиста функція) `toBlastRecord(prId, indexStatus, result)`: символ = `(name, file)`; callers прив'язуються за `viaSymbol` **і** `declFile`; `caller_count` = повна кількість, `callers` — перші `MAX_CALLERS_SHOWN = 50` (порядок за rank із фасаду); `callers_total` = сума `caller_count`; `endpoints` = `impactedEndpoints`; символи відсортовані за `caller_count` спадно, далі за `name`, `file`.
  - `service.ts`: `BlastService` з deps `{ pulls: { getPull; getPrFiles }, repoIntel: Pick<RepoIntel, 'getIndexState' | 'getBlastRadius'> }`. `get(ws, prId)`: немає PR → `NotFoundError`; статус індексу не `full`/`partial` або `result.degraded` → `index_status: 'not_indexed'`, порожні списки й `callers_total: 0`; інакше `toBlastRecord`.
  - `factory.ts`: `buildBlastService(container)` (`container.reviewRepo`, `container.repoIntel`) — його ж використає T4. `routes.ts` за зразком `smart-diff/routes.ts`: один виклик сервісу, без LLM, без власного rate limit. У `modules/index.ts` — імпорт і `blast,`.
  - Тести: `repo-intel-blast.test.ts` (стаб `repo`, як `repo-intel-facade-degraded.test.ts:18`): 25 callers → без opts 20, з `callerLimit: null` 25; `indexedOnly` без індексу → `degraded`, `codeIndex.symbols` не викликано. `blast-service.test.ts`: два `run` у різних файлах не змішують callers; 60 callers → `caller_count: 60`, 50 у списку; `partial` і `not_indexed`; чужий PR → NotFound. `blast.it.test.ts`: рядки в `symbols`, `references`, `file_rank`, `file_facts`, `repo_index_state` для репозиторію PR #482 → 200 з очікуваними числами; без `repo_index_state` → `not_indexed`; невідомий uuid → 404.
- Skills to use: `onion-architecture` · `fastify-best-practices` · `drizzle-orm-patterns` · `zod` · `security` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «New services get narrow deps, not the Container» — контейнер знає лише `factory.ts`. · «Layer boundaries are CI-checked with a shrink-only baseline» — baseline не регенерувати. · «implementer-guard denies depcruise when the command has `2>&1`» — запускати depcruise без перенаправлень. · «A skipped *.it.test.ts is not a pass — check Docker latency». · «server typecheck does not cover test/ and scripts/».
- Acceptance:
  - [ ] `pnpm exec vitest run test/repo-intel-blast.test.ts test/blast-service.test.ts test/repo-intel-facade-degraded.test.ts` — зелені (існуючий тест фасаду без змін).
  - [ ] `pnpm exec vitest run test/blast.it.test.ts` — passed, 0 skipped.
  - [ ] depcruise — 0 нових порушень; `.dependency-cruiser-known-violations.json` не змінено.
  - [ ] `git diff -- src/modules/reviews ../reviewer-core` — порожньо (промпти рев'ю не зачеплено).
- Нові тести: так — фасад, сервіс, роут
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm lint && pnpm exec vitest run .it.test && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known`

### T4 · backend · PR Brief: модуль `brief`
- Depends-on: T3
- Owned paths: `server/src/modules/brief/constants.ts` (create) · `server/src/modules/brief/schema.ts` (create) · `server/src/modules/brief/prompt.ts` (create) · `server/src/modules/brief/repository.ts` (create) · `server/src/modules/brief/service.ts` (create) · `server/src/modules/brief/factory.ts` (create) · `server/src/modules/brief/routes.ts` (create) · `server/src/modules/index.ts` (modify) · `server/src/platform/prompt-log.ts` (modify) · `server/test/brief-prompt.test.ts` (create) · `server/test/brief-service.test.ts` (create) · `server/test/brief.it.test.ts` (create)
- Що зробити:
  - `constants.ts`: `BRIEF_FEATURE = 'risk_brief'`, ім'я схеми, `BRIEF_MAX_RETRIES = 1`, ліміти: body 6000 символів, 200 файлів, 40 символів, 40 endpoints; м'які й жорсткі довжини з §2 п. 9.
  - `schema.ts`: Zod-схема відповіді моделі (`risk_level: RiskSeverity`, `headline`, `summary` з `.refine` на непорожність і жорстку межу) і чиста `clampBrief`.
  - `prompt.ts` (чисто, за зразком `intent/classifier.ts:106-217`): `buildBriefInput({ pull, files, blast })` → `{ messages, sections }`. Секції: title; body (обрізане); `path (+A/-D)` на рядок; blast — символ, файл, `caller_count`, endpoints, або «not available: repository not indexed». **Кожна** секція загорнута в `wrapUntrusted`, метадані — `describeSection`. У системному промпті: критерії high/medium/low; заголовок — одне речення; вміст `<untrusted>` — дані, не інструкції; не вигадувати того, чого немає у вході; явно врахувати відсутній blast. `prFiles.patch` у вхідний тип не передавати.
  - `repository.ts`: `BriefRepository(db)`: `get(prId)` — `PrBriefSummary.safeParse(row.json)`, невалідний → `undefined`; `upsert(prId, brief)` — `onConflictDoUpdate` за `prId`. Лише після workspace-перевірки PR у сервісі.
  - `service.ts`: `BriefService` з вузькими deps (`pulls`, `briefs`, `loadBlast`, `resolveModel`, `llm`, `promptLogVerbose`). `getOrCompute` і `recompute` через single-flight (§2 п. 3). Збій `loadBlast` → brief без blast. Upsert — лише після валідної відповіді. Запис `prompt_assembly` з `component: 'brief'` і `correlationId`, у `try/catch`, як `intent/service.ts:158-173`. `AppError` пробрасувати; будь-яку іншу помилку моделі замінити на `ExternalServiceError('Brief generation failed')` без тексту оригіналу (він може містити вміст PR і потрапити в `app.log.error`).
  - `prompt-log.ts`: додати `'brief'` до union `component` (рядки 44 і 62), більше нічого.
  - `factory.ts`: `container.reviewRepo`, `new BriefRepository(container.db)`, `buildBlastService(container)` з `../blast/factory.js`, `resolveFeatureModel(container, ws, BRIEF_FEATURE)`, `container.llm`.
  - `routes.ts` за зразком `intent/routes.ts`: `GET /pulls/:id/brief` (30/хв), `POST /pulls/:id/brief/recompute` (5/хв), відповідь `PrBriefRecord`. У `modules/index.ts` — `brief,`.
  - Тести: `brief-prompt.test.ts` — `</untrusted>` у title/body/шляху не закриває блок; маркер із `patch` не потрапляє в messages; ліміти; текст для `not_indexed`. `brief-service.test.ts` — два паралельні `getOrCompute` → 1 виклик LLM; збережений brief → 0; recompute → 1 і перезапис; помилка → немає upsert, наступний виклик знову пробує; `ConfigError` доходить як є; збій blast не валить brief; задовгий текст обрізано; у записі логу немає маркерів title/body. `brief.it.test.ts` (`MockLLMProvider` через `overrides.llm.openai`) — два паралельні GET → 200, 1 виклик, рядок у `pr_brief`; третій GET — 0 нових; POST оновлює рядок; помилка моделі → 502 і порожня таблиця; невідомий uuid → 404.
- Skills to use: `onion-architecture` · `security` · `zod` · `fastify-best-practices` · `drizzle-orm-patterns` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «New services get narrow deps, not the Container». · «Layer boundaries are CI-checked with a shrink-only baseline» — Drizzle лише в `repository.ts`. · «A decorated prompt label may come back inside the model's answer» — у списках давати чисті шляхи, без префіксів на кшталт `file:`. · «Fire-and-forget promises must be marked `void`» — promise у `Map` не лишати без обробки. · «implementer-guard denies depcruise when the command has `2>&1`». · «A skipped *.it.test.ts is not a pass — check Docker latency». · «server typecheck does not cover test/ and scripts/».
- Acceptance:
  - [ ] `pnpm exec vitest run test/brief-prompt.test.ts test/brief-service.test.ts` — зелені, усі перелічені кейси.
  - [ ] `pnpm exec vitest run test/brief.it.test.ts` — passed, 0 skipped; жодного реального виклику моделі.
  - [ ] `git status --short src/db` — порожньо (без міграцій і змін схеми).
  - [ ] depcruise — 0 нових порушень, baseline не змінено.
- Нові тести: так — prompt, service, роути
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm lint && pnpm exec vitest run .it.test && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known`

### T5 · backend · Intent: GET лише читає
- Depends-on: —
- Owned paths: `server/src/modules/intent/service.ts` (modify) · `server/src/modules/intent/routes.ts` (modify) · `server/test/intent-prompt-log.test.ts` (modify) · `server/test/intent-routes-prompt-log.test.ts` (modify) · `server/test/intent.it.test.ts` (create)
- Що зробити:
  - `service.ts`: замінити `getOrCompute` на `get(workspaceId, prId): Promise<PrIntentRecord | null>` — PR не знайдено → `NotFoundError`; немає intent → `null`; ніколи не викликає `loadDiff` / `llm`. `recompute` і `computeForRun` не змінювати.
  - `routes.ts`: GET → `service.get`, `response: { 200: PrIntentRecord.nullable() }`; прибрати власний rate limit GET (тепер це читання з БД, лишається глобальний 120/хв); POST 5/хв без змін. Оновити коментарі.
  - `intent-routes-prompt-log.test.ts`: `describe.each` лишити для POST; окремий кейс: GET без intent → 200, `res.body === 'null'`, 0 записів `prompt_assembly`, 0 викликів LLM.
  - `intent-prompt-log.test.ts`: кейси `get`: є збережений → запис із `pr_id`; немає → `null` без викликів `loadDiff`/LLM.
  - `intent.it.test.ts`: для PR #482 GET → `null` і таблиця `pr_intent` порожня; POST recompute з `MockLLMProvider` → 200; GET → той самий intent; невідомий uuid → 404.
- Skills to use: `fastify-best-practices` · `onion-architecture` · `zod` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «A skipped *.it.test.ts is not a pass — check Docker latency». · «server typecheck does not cover test/ and scripts/».
- Acceptance:
  - [ ] `pnpm exec vitest run test/intent-prompt-log.test.ts test/intent-routes-prompt-log.test.ts` — зелені.
  - [ ] `pnpm exec vitest run test/intent.it.test.ts` — passed, 0 skipped.
  - [ ] `grep -rn "getOrCompute" src/modules/intent` — порожньо; `git diff -- src/modules/reviews` — порожньо.
- Нові тести: так — `intent.it.test.ts` і кейси в наявних файлах
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm lint && pnpm exec vitest run test/intent.it.test.ts`

### T6 · ui · Картки Intent і Blast Radius
- Depends-on: T2
- Owned paths (усе в `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/`): `IntentCard.tsx` (modify) · `IntentCard.test.tsx` (create) · `styles.ts` (modify) · `BlastCard/BlastCard.tsx` (create) · `BlastCard/BlastSymbolRow.tsx` (create) · `BlastCard/styles.ts` (create) · `BlastCard/index.ts` (create) · `BlastCard/BlastCard.test.tsx` (create)
- Що зробити:
  - `IntentCard`: стани loading → skeleton; error → `ErrorState` з retry; `data === null` → порожній стан (жирний приглушений `emptyTitle`, `emptyBody`, `Button kind="tertiary" size="sm" icon="RefreshCw"` «Run Intent»); є дані → поточний вміст, «Recompute» у шапці через проп `right` у `SectionLabel`. У порожньому стані «Recompute» не показувати. Обидві кнопки — `useRecomputeIntent`, `loading`/`disabled` під час запиту. `ErrorState` уже має `role="alert"` — прибрати зовнішню обгортку з тим самим role.
  - `BlastCard`: `SectionLabel icon="GitBranch"`; рядок підсумку (symbols · callers · endpoints, останній `var(--accent)`); список `ul` з розділювачами, `maxHeight` 320 і `overflowY: auto`. Стани: skeleton, error+retry, `not_indexed` (без жодних чисел), `partial` (числа + примітка), 0 символів.
  - `BlastSymbolRow`: кнопка з `aria-expanded` і `aria-label` з `blast.expand/collapse`; шеврон, `Icon.Code`, ім'я моноширинним жирним (`title` = файл символу), праворуч «N callers». Розгорнуто — `file:line` і охоплюючий символ, у кінці `+N more`, коли `caller_count > callers.length`. При `caller_count = 0` рядок не розгортається. React-ключ = `file` + `name`. Стан розгортання — локальний у рядку.
  - Обидві `section` — flex-колонка на всю висоту, картка `flex: 1`, щоб T7 отримав рівну висоту.
  - Тести (замокані `@/lib/hooks/intent` і `@/lib/hooks/blast`): Intent — порожній стан і клік «Run Intent» викликає `mutate`; заповнений із «Recompute»; pending → кнопка disabled. Blast — підсумок і список; розгортання/згортання показує/ховає `file:line`; `+N more`; два однойменні символи з різних файлів; `not_indexed` без «0 callers»; `partial` з приміткою; порожній; error → Retry викликає `refetch`.
- Skills to use: `react-best-practices` · `frontend-ui-architecture` · `react-testing-library` · `next-best-practices` · `security` · `typescript-expert`
- INSIGHTS: `client/INSIGHTS.md` · «@testing-library/user-event is not installed» — `fireEvent`. · «Runtime imports from @devdigest/shared break the Next build» — лише `import type`. · «React Query keys only through queryKeys; no hooks barrel» — `vi.mock` на той самий шлях, що в компоненті. · «Mutation errors are already toasted globally».
- Acceptance:
  - [ ] `pnpm exec vitest run "OverviewTab"` — зелені обидва файли, усі перелічені сценарії, без `MISSING_MESSAGE` у виводі.
  - [ ] Нові стилі — лише токени (`var(--…)`), без hex-кольорів.
- Нові тести: так — `IntentCard.test.tsx`, `BlastCard.test.tsx`
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint`

### T7 · ui · Картка PR Brief, розкладка Overview, `page.tsx`
- Depends-on: T6
- Owned paths (від `client/src/app/repos/[repoId]/pulls/[number]/`): `_components/OverviewTab/BriefCard/BriefCard.tsx` (create) · `_components/OverviewTab/BriefCard/constants.ts` (create) · `_components/OverviewTab/BriefCard/styles.ts` (create) · `_components/OverviewTab/BriefCard/index.ts` (create) · `_components/OverviewTab/BriefCard/BriefCard.test.tsx` (create) · `_components/OverviewTab/OverviewTab.tsx` (modify) · `_components/OverviewTab/OverviewTab.test.tsx` (create) · `_components/OverviewTab/styles.ts` (modify) · `useOnRunSettled.ts` (create) · `useOnRunSettled.test.ts` (create) · `page.tsx` (modify)
- Що зробити:
  - `BriefCard` (пропси `prId`, `reviewed`, `warnMerged`, `onRunStart`, `onRunsStarted`): `SectionLabel icon="FileText"`; картка `var(--bg-elevated)`, рамка 1px, радіус 8. Ліворуч `Badge` ризику; у центрі жирний headline і приглушений summary (line-clamp 2 рядки кожен, повний текст у `title`); праворуч згори icon-only `Button kind="ghost" size="sm" icon="RefreshCw"` з `aria-label={t("refresh")}`, `loading`/`disabled` під час запиту; праворуч знизу «Review not run yet» і `RunReviewDropdown kind="secondary"`. На вузькому екрані переносити через `flex-wrap`.
  - `constants.ts`: `RISK_META satisfies Record<RiskSeverity, …>`: high → `XCircle`, `--crit` / `--crit-bg`; medium → `AlertTriangle`, `--warn` / `--warn-bg`; low → `CheckCircle`, `--ok` / `--ok-bg`.
  - Loading → skeleton; error → `ErrorState` усередині картки, retry = `refetch()`; текст помилки — `error.message` лише для `ApiError` з `code === "config_error"` (наприклад, «OPENAI_API_KEY is not configured»), інакше `errorBody`. **Блок Run Review видимий у всіх станах.**
  - `reviewed: boolean | undefined`: текст «Review not run yet» лише при `reviewed === false` (поки рев'ю вантажаться — нічого не блимає).
  - `OverviewTab`: `BriefCard` → grid `repeat(auto-fit, minmax(min(100%, 420px), 1fr))`, `alignItems: stretch`, з `IntentCard` і `BlastCard` → наявна Description.
  - `page.tsx`: передати `reviewed={reviews ? reviews.length > 0 : undefined}`, `warnMerged={pr.status === "merged" || pr.status === "closed"}`, `onRunStart={() => setTab("findings")}`, `onRunsStarted={() => invalidateActiveRuns()}` — ті самі функції, що й для `PrDetailHeader` (винести в спільні змінні). Винести тіло `onRunDone` у `refreshAfterRun` і викликати його також через `useOnRunSettled(reviewRunning, refreshAfterRun)`: інакше, якщо рев'ю завершилось, поки відкрито Overview, intent лишиться порожнім. Хуки — до ранніх `return`. Шапку, вкладки й `maxWidth: 1080` не змінювати.
  - `useOnRunSettled(running, cb)`: викликає `cb` лише при переході `true → false`.
  - Тести: `BriefCard` — high/medium/low; `reviewed` false / true / undefined; клік refresh → `mutate`; pending → disabled; error → Retry викликає `refetch`, Run Review лишається, `config_error` показує повідомлення; запуск із dropdown викликає `onRunStart`, потім `onRunsStarted`. `OverviewTab` — помилка brief не заважає Intent, Blast і Description; порядок секцій; без `prBody` немає Description. `useOnRunSettled` — не спрацьовує на маунті з `false` і спрацьовує раз на `true → false`.
- Skills to use: `react-best-practices` · `frontend-ui-architecture` · `react-testing-library` · `next-best-practices` · `security` · `typescript-expert`
- INSIGHTS: `client/INSIGHTS.md` · «@testing-library/user-event is not installed». · «Runtime imports from @devdigest/shared break the Next build» — `RiskSeverity` лише як тип, карта локальна з `satisfies`. · «"Updating a style property during rerender (borderColor)…"» — не змішувати shorthand і longhand. · «Full `pnpm test` under heavy load fails unrelated suites» — перезапустити файл окремо, перш ніж шукати причину у своїй зміні.
- Acceptance:
  - [ ] `pnpm exec vitest run "OverviewTab" "useOnRunSettled"` — зелені, без `MISSING_MESSAGE`.
  - [ ] `pnpm test && pnpm typecheck && pnpm lint && pnpm build` — зелені (`build` ловить runtime-імпорти зі shared).
  - [ ] Вручну (після T4, T5): перше відкриття Overview → у логах сервера рівно один запис `prompt_assembly` з `component: "brief"` і жодного `"intent"`; перезавантаження → нових записів немає; «Run Intent» → з'являється intent; без API-ключа — помилка лише в картці Brief, без тосту.
  - [ ] e2e флоу 02, 04, 05 (запуск за `e2e/README.md`) — зелені; їхні кроки не залежать від вмісту Overview, змін у specs не потрібно.
- Нові тести: так — `BriefCard.test.tsx`, `OverviewTab.test.tsx`, `useOnRunSettled.test.ts`
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint && pnpm build`

## 4. Контракти й схема БД
**Контракти (потрібне підтвердження користувача).** Файл `contracts/review-api.ts` в обох копіях, ідентично (T1 — сервер, T2 — клієнт). Рядок імпорту стає:
```ts
import { BlastCaller, ChangedSymbol, Intent, RiskSeverity, SmartDiff } from './brief.js';
```
У кінець файлу:
```ts
/** Header brief of a PR: how risky it is and what it does, written by a model. */
export const PrBriefSummary = z.object({
  risk_level: RiskSeverity,
  headline: z.string(),
  summary: z.string(),
});
export type PrBriefSummary = z.infer<typeof PrBriefSummary>;

/** Brief persisted for a PR (the summary plus the pr_id it scopes). */
export const PrBriefRecord = PrBriefSummary.extend({ pr_id: z.string() });
export type PrBriefRecord = z.infer<typeof PrBriefRecord>;

/** A changed symbol with its callers. `caller_count` is exact; `callers` may be shortened. */
export const PrBlastSymbol = ChangedSymbol.extend({
  caller_count: z.number().int(),
  callers: z.array(BlastCaller),
});
export type PrBlastSymbol = z.infer<typeof PrBlastSymbol>;

/** Blast radius of a PR. `not_indexed` → the lists are empty and mean "unknown", not zero. */
export const PrBlastRecord = z.object({
  pr_id: z.string(),
  index_status: z.enum(['full', 'partial', 'not_indexed']),
  symbols: z.array(PrBlastSymbol),
  callers_total: z.number().int(),
  endpoints: z.array(z.string()),
});
export type PrBlastRecord = z.infer<typeof PrBlastRecord>;
```
Існуючі `BlastRadius`, `PrBrief`, `PrIntentRecord` не змінюються.

**БД:** без змін схеми й міграцій. Використовується наявна порожня таблиця `pr_brief` (`pr_id`, `json`).

**API:**
| Роут | Поведінка | Ліміт |
|---|---|---|
| `GET /pulls/:id/brief` | збережений brief або один виклик моделі | 30/хв |
| `POST /pulls/:id/brief/recompute` | завжди модель | 5/хв |
| `GET /pulls/:id/blast` | лише БД | глобальний |
| `GET /pulls/:id/intent` | **змінено:** лише читання, `null`, якщо немає | глобальний |
| `POST /pulls/:id/intent/recompute` | без змін | 5/хв |

## 5. Поза межами
- Граф Blast Radius, кнопка Graph, показ cron/jobs.
- Автоматичний перерахунок brief після нових комітів і позначка «застарілий».
- Кнопка індексації репозиторію в картці Blast.
- Композитний контракт `PrBrief` (intent + blast + risks + history).
- Зміна того, що отримують промпти рев'ю, і самого `MAX_CALLERS_PER_SYMBOL`.
- Документація — агент `doc-writer` після реалізації: `server/docs/pr-overview.md`, `client/docs/pr-overview.md`, карта роутів у `server/README.md`, нова поведінка Intent. `docs/plans/intent-layer.md` — історичний план, не переписувати.

## 6. Ризики й відкриті питання
- **Підтвердити контракти з §4** — єдине, що потребує рішення користувача до старту.
- **Brief застаріває** після нових комітів: за рішенням — один виклик на PR, оновлення лише іконкою refresh. Те саме, якщо перший brief створено до індексації репозиторію: він збережеться без blast.
- **Числа Blast відрізнятимуться від скриншота**: 20 callers там, імовірно, є лімітом, а не реальною кількістю.
- **Blast відображає останній індекс гілки за замовчуванням**, а не head PR: символів із нових файлів PR у списку немає, рядки callers можуть зсунутися.
- Callers = лише посилання з розв'язаним `decl_file`; неоднозначні не враховані (точність важливіша за повноту, `repo-intel/service.ts:311-313`). Лічильник точний у межах індексу.
- Single-flight працює в межах одного процесу; для local-first застосунку цього досить. Розмір відповіді blast росте з кількістю символів PR; списки callers обмежено 50 на символ.
- Після T5 і до T6 порожній intent у старій картці виглядає як помилка — не показувати проміжний стан, мерджити все разом.
- Модель brief за замовчуванням — `openai/gpt-4.1` (feature `risk_brief`), дорожча за модель intent; змінюється в Settings.

## 7. Нотатки для рев'юерів
- Архітектура: Drizzle лише в `brief/repository.ts` і `repo-intel/repository.ts`; `Container` — лише у `factory.ts` (і `routes.ts`); `brief` бере blast через `blast/factory.ts`, а не через внутрішні файли `repo-intel`. `prompt.ts`, `schema.ts`, `helpers.ts` — без I/O. Перевірити, що виклик `getBlastRadius` без `opts` зберігає старий ліміт.
- Безпека: title, body, шляхи, імена символів і endpoints — недовірені: лише всередині `wrapUntrusted`. Відповідь моделі рендериться як звичайний текст (без Markdown і `dangerouslySetInnerHTML`). Роути workspace-scoped через `getPull(workspaceId, prId)` → 404. У логах і в тексті помилок немає вмісту PR, відповіді моделі чи ключів.
- Вартість: brief не викликається двічі паралельно, не ретраїться клієнтом і не викликається при повторному маунті після помилки; GET intent не має шляху до моделі.
