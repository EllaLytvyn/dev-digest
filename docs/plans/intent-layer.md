# Development Plan: Intent Layer
Статус: READY · Дата: 2026-12-08 · Slug: intent-layer

## 1. Мета і definition of done
Перед рев'ю окремий дешевий виклик (OpenRouter, слот `review_intent`) пояснює, НАВІЩО відкрито PR і що входить у його scope. Результат — наявний контракт `Intent { intent, in_scope[], out_of_scope[] }`; поле `intent` у UI підписане як summary. Intent зберігається в `pr_intent`, рахується, коли його ще немає, і перераховується кнопкою. Він потрапляє в промпт рев'юера як `## Intent`, а правило scope там просить один сигнал замість багатьох коментарів поза scope. Картка INTENT стоїть на Overview, тобто перед результатами рев'ю. У логах видно два окремі виклики, а склад промпту записується лише розмірами.

| Вимога | Задачі |
|---|---|
| Класифікатор на дешевій моделі; вхід: title, body, issue, plan/spec, шляхи + `@@` headers, без +/- рядків | T4, T5 |
| Intent зберігається на PR, є кнопка перерахунку | T5, T7 |
| Intent у промпті рев'юера; правило scope з одним сигналом | T3, T6 |
| Картка INTENT перед результатами рев'ю | T7 |
| Окрема дешева модель (Settings, слот `review_intent`) | T1, T2 |
| Логи: модель, склад промпту, оцінка токенів, джерела; без вмісту і секретів | T4, T5, T6 |
| Порожній опис → intent з title + шляхів + headers, позначка низької впевненості | T4 |
| **Plan / spec обов'язково враховано** — і як посилання в описі (зокрема файл, доданий у цьому ж PR), і як план / spec, вставлений прямо в тіло PR; недоступне → позначка, без вигадок | T0, T2, T4, T5 |
| Ticket з опису реально використано; недоступне → позначка | T4 |

## 2. Джерела даних
| Джерело | Як дістаємо | Ліміт | Недоступне |
|---|---|---|---|
| Title, body | `pull_requests` (DB, `getPull`) | body ≤4000 символів; **якщо в body є вбудований plan/spec — ≤16 000** (див. нижче) | порожній body → примітка про низьку впевненість |
| **Вбудований plan / spec у тілі PR** | `detectInlinePlan(body)` у `classifier.ts`: заголовок рівня 1–3 зі словами `plan`, `implementation plan`, `development plan`, `spec`, `specification`, `requirements`, `acceptance criteria`, `design`, `план`, `специфікація`, `вимоги`, `критерії приймання` **або** ≥3 пункти чек-ліста `- [ ]` / `- [x]` | весь body до 16 000 символів, обрізання логується | — (body є завжди, коли план вбудований) |
| Issue: `#N`, `closes\|fixes\|resolves #N`, issue-URL того самого репо | `GitHubClient.getIssue` (`server/src/vendor/shared/adapters.ts:164`) | ≤3 після дедупу, body ≤3000 символів кожне | пропускаємо + примітка `#N — unavailable` |
| **Plan / spec за посиланням**: markdown-посилання `[…](path)`, голий шлях або blob-URL `https://github.com/<owner>/<repo>/blob/<ref>/<path>` того самого репо; шлях має сегмент `docs`, `specs`, `spec`, `plans`, `plan`, `rfcs` або `adr` **на будь-якій глибині** (`docs/plans/x.md`, `server/specs/M3-x.md`) і розширення `.md/.mdx/.txt/.rst/.adoc` | **спершу на коміті PR**: `git.readFileAtRef(repo, 'pr-<N>', path)` (T0; `git show`, той самий захист шляху) — так знаходиться і план, доданий у цьому ж PR; fallback — робоче дерево клону `readContainedFile(repo.clonePath, path)` (`server/src/platform/contained-read.ts:18`) | ≤3 файли, ≤8000 символів кожен | немає клону / не знайдено на жодному ref → примітка `path — not found` |
| Зовнішні http(s) URL | **не дістаємо**: у репо немає SSRF-безпечного fetch-хелпера [S7] | — | примітка `url — external links not fetched` |
| Шляхи файлів + `@@` headers | вже завантажений `UnifiedDiff` (`diff.files[].hunks` → `@@ -a,b +c,d @@`) | ≤300 файлів, ≤8 headers на файл | — |

Загальний бюджет посилань — 16 000 символів. Обрізання логується. Резолвер ніколи не кидає виняток.

**Пріоритет scope-сигналів у системному промпті класифікатора:** plan / spec (вбудований або за посиланням) — найсильніший: `in_scope` / `out_of_scope` мають відповідати йому, зокрема його розділам «Поза межами / Out of scope»; далі issue, далі опис, далі title + шляхи + `@@` headers. У user-повідомленні plan/spec іде окремою секцією `## Plan / spec` (вбудований — `wrapUntrusted('plan:inline', …)`, за посиланням — `wrapUntrusted('plan:<path>', …)`), а не загубленим усередині body.

**Низька впевненість і відсутній контекст без зміни схеми.** Ці примітки дописує КОД, а не модель: короткий детермінований текст додається в кінець збереженого `intent`. Приклади: `(low confidence: empty description; no issue/plan found)` і `(unavailable: docs/plans/x.md — not found; https://… — external links not fetched)`. Картка показує це як є, і модель не може «домислити» відсутнє.

## 3. Послідовність викликів
```mermaid
sequenceDiagram
  autonumber
  participant UI as Client (IntentCard)
  participant API as /pulls/:id/intent
  participant IS as IntentService
  participant REF as references.ts
  participant SRC as GitHub getIssue / clone (pr-N, fallback working tree)
  participant CL as Cheap LLM (review_intent)
  participant DB as pr_intent
  participant EX as ReviewRunExecutor
  participant RC as reviewer-core
  participant ML as Main LLM (agent.model)

  UI->>API: GET /pulls/:id/intent
  API->>IS: getOrCompute(ws, prId)
  IS->>DB: getIntent(prId)
  alt є в БД
    DB-->>UI: PrIntentRecord (без виклику LLM)
  else немає
    IS->>REF: parse(body) + detectInlinePlan(body) + resolve(refs)
    REF->>SRC: getIssue(N) / readFileAtRef(pr-N, path) → fallback readContainedFile(path)
    SRC-->>REF: текст або збій (→ примітка unavailable)
    IS->>CL: completeStructured(Intent), лише headers
    CL-->>IS: Intent + usage
    IS->>DB: upsertIntent (+ примітки коду)
    IS-->>UI: PrIntentRecord
  end
  UI->>API: POST /pulls/:id/intent/recompute
  API->>IS: recompute (завжди викликає LLM)
  Note over EX: POST /pulls/:id/review
  EX->>IS: computeForRun(ws, pull, repo, diff)
  IS->>DB: getIntent(prId)
  alt є в БД
    DB-->>IS: збережений intent (без виклику LLM)
  else немає
    IS->>CL: completeStructured(Intent) на вже завантаженому diff
    IS->>DB: upsertIntent
  end
  IS-->>EX: intent string або null (нефатально)
  EX->>RC: reviewPullRequest({..., intent})
  RC->>ML: prompt з ## Intent (wrapUntrusted)
  ML-->>RC: findings → groundFindings
```

## 4. Зміни
- **Схема БД: без змін, міграції немає.** Перевикористовуємо `pr_intent` (`server/src/db/schema/reviews.ts:55-62`) і `upsertIntent`/`getIntent` (`server/src/modules/reviews/repository.ts:135-141`) як є. Окремого стану «застарів» немає: intent рахується, коли його немає, а після оновлення PR користувач тисне Recompute.
- **Контракти:** нових форм немає; `Intent` і `PrIntentRecord` (`contracts/review-api.ts:60`) лишаються як є. Порт `GitClient` отримує **адитивний** метод `readFileAtRef` (T0, обидві копії `adapters.ts`). Ще одна правка — дефолт `review_intent` у `FEATURE_MODELS`: `openrouter` / `google/gemini-3.1-flash-lite` у server copy, client copy і `client/src/lib/feature-models.ts`.
- **API** (новий модуль `intent`):
  - `GET /pulls/:id/intent` → `200 PrIntentRecord`; рахує, якщо запису немає; `404` для PR з іншого workspace.
  - `POST /pulls/:id/intent/recompute` → `200 PrIntentRecord`, з `rateLimit { max: 5, timeWindow: '1 minute' }` (шаблон `reviews/routes.ts:29`).
- **Prompt builder** (reviewer-core): `PromptParts.intent?: string`, `ReviewInput.intent?: string`.
  - Секція `## Intent\n${wrapUntrusted('intent', intent)}` стоїть ПІСЛЯ `## Callers of changed symbols` і ПЕРЕД `## Diff to review` (`reviewer-core/src/prompt.ts:115-120`).
  - Порожній або відсутній intent → промпт байт-у-байт такий самий, як зараз. `INJECTION_GUARD` не змінюється.
  - Фільтр scope — **лише правило в тексті**, який будує сервер (`formatIntentForPrompt` у T4): «Do not comment on code outside this intent's scope. If a serious problem is out of scope, report ONE signal finding, not many.» Кодового фільтра і нового поля Finding немає.
- **UI:** `IntentCard` у `OverviewTab/`:
  - мітка INTENT і summary у вигляді цитати;
  - списки IN SCOPE ✓ / OUT OF SCOPE ✗;
  - кнопка Recompute зі станом завантаження;
  - тексти через next-intl.
  RISK AREAS сюди не входять — це майбутній окремий блок PR Brief зі своїм слотом `risk_brief` і контрактом `Risks`; для нього потрібен аналіз коду, а класифікатор працює без тіл диффу. Settings коду не потребують: слот уже рендериться (`SettingsModels.tsx:39`).
- **Логування** (через `RunLogger` у run, через pino у маршруті; вміст ніколи не логується, тому окремий модуль редакції не потрібен):
  - (a) `intent: classifier call — openrouter/<model>`, окремо від наявного рядка основного рев'ю `Starting review with agent … (<provider>/<model>)` (`run-executor.ts:160`);
  - (b) `intent: composition — title Nch · body Nch · issues [#12] Nch · refs [docs/plans/x.md] Nch (truncated) · files N · hunk headers N`;
  - (c) `intent: header-only ~N tok vs full diff ~M tok → saved ~X (Y%) (estimate, chars/4)` [S4], а після виклику — `intent: usage in=… out=…` з `res.tokensIn/out`.

## 5. Задачі
| ID | Type | Depends-on | Можна паралельно з |
|---|---|---|---|
| T0 | backend | — | T1, T2, T3, T7 |
| T1 | backend | — | T0, T2, T3, T4, T7 |
| T2 | ui | — | T1, T3, T4, T7 |
| T3 | core | — | T1, T2, T4, T7 |
| T4 | backend | T0 | T1, T2, T3, T7 |
| T5 | backend | T0, T1, T4 | T7 |
| T6 | backend | T3, T5 | T7 |
| T7 | ui | — | усі |

```mermaid
flowchart LR
  T1[T1 backend: default model] --> T5[T5 backend: service + routes]
  T0[T0 backend: GitClient.readFileAtRef] --> T4
  T0 --> T5
  T4[T4 backend: references + classifier] --> T5
  T3[T3 core: ## Intent] --> T6[T6 backend: run-executor]
  T5 --> T6
  T2[T2 ui: default model mirror]
  T7[T7 ui: IntentCard + hooks]
```

### T0 · backend · `GitClient.readFileAtRef` — читати plan/spec на коміті PR
- Depends-on: —
- Owned paths: `server/src/vendor/shared/adapters.ts` (modify, лише ДОДАТИ метод) · `server/src/adapters/git/simple-git.ts` (modify) · `server/src/adapters/mocks.ts` (modify) · `server/test/git-read-at-ref.test.ts` (create)
- Що зробити: до порту `GitClient` (`adapters.ts:205-227`) додати `readFileAtRef(repo: RepoRef, ref: string, path: string): Promise<string>`. Реалізація в `simple-git.ts` — `git show <ref>:<path>` у клоні з тим самим захистом шляху, що й `readFile` (`simple-git.ts:267-275`: відкидати `..`, абсолютні шляхи, NUL); `ref` дозволено лише як `pr-<digits>` або 7–40 hex (SHA). `MockGitClient` отримує map `{ 'ref:path': content }`. Клієнтську копію `adapters.ts` змінює T2.
- Skills to use: `onion-architecture` (порт + адаптер) · `security` (path / ref injection) · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «@devdigest/shared copies still drift» — правка однакова з T2.
- Acceptance:
  - [ ] `git-read-at-ref.test.ts` (unit, без Docker — через `MockGitClient` і чисту функцію валідації): `ref='pr-12'` і SHA приймаються; `ref='main; rm -rf'`, `ref='--output=x'`, `path='../.env'`, `path='/etc/passwd'` відкидаються з помилкою.
  - [ ] `git diff main -- server/src/vendor/shared/adapters.ts` — лише додані рядки.
- Нові тести: так.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T1 · backend · Дефолтна дешева модель `review_intent` (server copy)
- Depends-on: —
- Owned paths: `server/src/vendor/shared/contracts/platform.ts` (modify)
- Що зробити: у `platform.ts:51-57` замінити `defaultProvider: 'openai', defaultModel: 'gpt-4.1'` на `'openrouter'`, `'google/gemini-3.1-flash-lite'` [S1][S2]. Нічого іншого не змінювати.
- Skills to use: `zod` · `typescript-expert`
- INSIGHTS:
  - `server/INSIGHTS.md` · «@devdigest/shared copies still drift» — правка має бути однаковою з T2;
  - `reviewer-core/INSIGHTS.md` · «@devdigest/shared resolves to the server's copy» — прогнати typecheck reviewer-core.
- Acceptance:
  - [ ] `git diff main -- server/src/vendor/shared` змінює рівно 2 рядки в `platform.ts`.
  - [ ] `cd reviewer-core && npm run typecheck` зелений.
- Нові тести: ні (дефолт перевіряє T5).
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T2 · ui · Дзеркало дефолту в клієнті
- Depends-on: — (значення зафіксоване в плані)
- Owned paths: `client/src/vendor/shared/contracts/platform.ts` (modify) · `client/src/vendor/shared/adapters.ts` (modify — той самий доданий метод `readFileAtRef`, що в T0) · `client/src/lib/feature-models.ts` (modify)
- Що зробити: та сама заміна, що в T1, у `client/src/vendor/shared/contracts/platform.ts:51-57` і `client/src/lib/feature-models.ts:21-27`.
- Skills to use: `typescript-expert` · `frontend-ui-architecture`
- INSIGHTS: `client/INSIGHTS.md` · «Runtime imports from @devdigest/shared break the Next build» — реєстр лишається локальним дзеркалом.
- Acceptance:
  - [ ] `grep -c "google/gemini-3.1-flash-lite"` дає 1 і для `client/src/lib/feature-models.ts`, і для client `platform.ts`.
  - [ ] `diff <(git diff -U0 main -- server/src/vendor/shared/contracts/platform.ts | grep '^[+-] ') <(git diff -U0 main -- client/src/vendor/shared/contracts/platform.ts | grep '^[+-] ')` порожній (виконати після T1).
- Нові тести: ні.
- Перевірка: `cd client && pnpm test && pnpm typecheck`

### T3 · core · Секція `## Intent` у промпті
- Depends-on: —
- Owned paths: `reviewer-core/src/prompt.ts` (modify) · `reviewer-core/src/review/run.ts` (modify) · `reviewer-core/test/prompt.test.ts` (modify) · `reviewer-core/test/run.test.ts` (modify)
- Що зробити:
  - `PromptParts.intent?: string`; рендерити `## Intent` + `wrapUntrusted('intent', …)` між callers і diff (`prompt.ts:115-120`); пропускати, коли рядок порожній після trim. `assembly` не змінювати (контракт `PromptAssembly` той самий).
  - `ReviewInput.intent?: string` передати в `promptParts` (`run.ts:130-139`).
- Skills to use: `onion-architecture` (purity) · `typescript-expert` · `security`
- INSIGHTS: `reviewer-core/INSIGHTS.md` · «Grounding caps a finding's span…» — `grounding.ts` не чіпати, gate лишається обов'язковим.
- Acceptance:
  - [ ] `prompt.test.ts` «## Intent»: при заданому intent секція є, загорнута в `<untrusted source="intent">`, стоїть після `## Callers…` і перед `## Diff to review`; `</untrusted>` усередині екранується.
  - [ ] `prompt.test.ts`: `intent: ''` / `undefined` → `messages` `toEqual` виклику без поля.
  - [ ] `run.test.ts`: `reviewPullRequest({…, intent:'X'})` → у `llm.calls[0]` user-повідомлення містить `## Intent`.
- Нові тести: так.
- Перевірка: `cd reviewer-core && npm test && npm run typecheck`

### T4 · backend · Чисті `references.ts` + `classifier.ts`
- Depends-on: T0 (сигнатура `readFileAtRef`)
- Owned paths: `server/src/modules/intent/constants.ts` (create) · `server/src/modules/intent/references.ts` (create) · `server/src/modules/intent/classifier.ts` (create) · `server/test/intent-references.test.ts` (create) · `server/test/intent-classifier.test.ts` (create)
- Що зробити:
  - `constants.ts`: ліміти з §2, `INTENT_FEATURE='review_intent'`, `INTENT_MAX_RETRIES=1`, тексти приміток.
  - `references.ts`:
    - `parseReferences(body, repo)` → `{ issues:number[], paths:string[], external:string[] }` з дедупом і лімітами; розпізнає markdown-посилання `[…](path)`, голі шляхи і blob-URL того самого репо; приймає шлях, якщо в ньому є сегмент `docs|specs|spec|plans|plan|rfcs|adr` **на будь-якій глибині** і розширення `.md/.mdx/.txt/.rst/.adoc`; відкидає `..`, абсолютні шляхи, NUL; якір `#…` і query зрізаються;
    - `resolveReferences(refs, { getIssue, readFileAtPrHead, readFile })` → `{ issues, docs, unavailable:string[], truncated:boolean }`. Для кожного шляху спершу `readFileAtPrHead(path)` (план, доданий у цьому ж PR), при помилці — `readFile(path)` з робочого дерева; обидва впали → `unavailable: path — not found`. Порти інжектуються; кожен збій потрапляє в `unavailable`; функція ніколи не кидає. Зовнішні URL одразу йдуть в `unavailable` як `external links not fetched` (у примітку — лише `origin+pathname`).
  - `classifier.ts`:
    - `detectInlinePlan(body)` → `boolean` (правило з §2: заголовок plan/spec/requirements/acceptance criteria/план/специфікація/вимоги або ≥3 пункти чек-ліста).
    - `buildClassifierInput({pull, resolved, diff})` → `{ messages, composition }`. Вхід містить title, body (≤4000, або ≤16 000 з позначкою `inline plan/spec`, якщо `detectInlinePlan`), окрему секцію `## Plan / spec` (вбудований план + файли за посиланнями, кожен через `wrapUntrusted('plan:…')`), issues через `wrapUntrusted` і файли з rebuilt `@@ -a,b +c,d @@` з `diff.files[].hunks`; **жодного** рядка з `diff.raw`;
    - `classifyIntent(llm, model, input)` → `llm.completeStructured({ schema: Intent, schemaName:'Intent', temperature:0, maxRetries })` (шаблон `conventions/service.ts:181-192`). При розрідженому вході системне правило вимагає best-effort intent з title + шляхів + headers, ніколи порожній;
    - `withNotes(intent, { lowConfidence, unavailable })` дописує примітки коду (§2);
    - `formatIntentForPrompt(intent)` → рядок + правило scope / одного сигналу (§4).
- Skills to use: `zod` · `security` · `onion-architecture` · `typescript-expert`
- INSIGHTS:
  - `server/INSIGHTS.md` · «A decorated prompt label may come back inside the model's answer» — мітки посилань без декору;
  - · «Layer boundaries are CI-checked…» — тут немає drizzle/fastify/SDK.
- Acceptance:
  - [ ] `intent-classifier.test.ts`: на diff з рядком `+  stripeKey: "sk_live_xxx"` `JSON.stringify(messages)` містить `@@ -10,3 +10,4 @@` і `src/config.ts`, але не містить `sk_live_xxx` і жодного рядка на `+`/`-`.
  - [ ] Там само: «sparse input still yields intent» (порожній body, без посилань → `MockLLMProvider` повертає Intent; `withNotes` додає `low confidence`).
  - [ ] `intent-classifier.test.ts`: «inline plan in body is kept»: body 9000 символів з `## Implementation plan` і чек-лістом → `detectInlinePlan=true`, у messages є секція `## Plan / spec` і кінцевий маркер плану `INLINE-END-77` (не обрізано на 4000); composition містить `inline plan/spec`. Body без заголовків і чек-ліста → `false`, ліміт 4000.
  - [ ] Там само: системний промпт містить правило пріоритету «plan/spec is the strongest scope signal».
  - [ ] `intent-references.test.ts`: `[plan](docs/plans/x.md)`, `server/specs/M3-intent.md`, `https://github.com/o/r/blob/feat/x/client/docs/a.md#top` → три шляхи (`docs/plans/x.md`, `server/specs/M3-intent.md`, `client/docs/a.md`); `src/index.ts` і `README.md` поза doc-сегментами — не беруться; `../.env`, `/etc/passwd`, `docs/../x.md` відкинуто; резолвер: `readFileAtPrHead` кидає, `readFile` повертає → вміст узято з робочого дерева; обидва кидають → `unavailable` з `not found`; `#12 closes #12 https://github.com/o/r/issues/12` → `issues=[12]`; резолвер з `getIssue`, що кидає, повертає `unavailable` з `#12`; `https://evil.example/a?token=x` → примітка без `token=`.
- Нові тести: так.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T5 · backend · `IntentService` + маршрути
- Depends-on: T0, T1, T4
- Owned paths: `server/src/modules/intent/service.ts` (create) · `server/src/modules/intent/factory.ts` (create) · `server/src/modules/intent/routes.ts` (create) · `server/src/modules/index.ts` (modify) · `server/test/intent-service.test.ts` (create) · `server/test/intent.it.test.ts` (create)
- Що зробити:
  - `IntentService` з вузькими deps: `{ repo: Pick<ReviewRepository,'getPull'|'getRepo'|'getIntent'|'upsertIntent'>, loadDiff, getIssue, readFileAtRef, readFile, resolveModel, llm }`.
  - Методи:
    - `getOrCompute(ws, prId, log?)`;
    - `recompute(ws, prId, log?)`;
    - `computeForRun(ws, pull, repo, diff, log)` — спершу `getIntent(pull.id)`: є запис → `log.info('intent: using stored intent (no LLM call)')` і повертає `formatIntentForPrompt(stored)` **без виклику моделі**; немає → рахує на вже завантаженому diff, зберігає `upsertIntent` і повертає рядок. Будь-яка помилка → `log.info('intent: unavailable — …')` і `null`.
  - Немає GitHub-токена → `getIssue` повертає null, тобто best-effort.
  - Логи (a)(b)(c) з §4.
  - `factory.ts`: `buildIntentService(container)`, який збирає залежності:
    - `repo = container.reviewRepo`;
    - `loadDiff` з `reviews/diff-loader.ts`;
    - `getIssue` через `container.github()`;
    - `readFileAtRef` через `container.git.readFileAtRef(repoRef, 'pr-' + pull.number, path)` (перед цим `container.git.fetchPullHead` — best-effort, як у `diff-loader`);
    - `readFile` через `readContainedFile`;
    - `resolveModel = resolveFeatureModel(container, ws, 'review_intent')`;
    - `llm = container.llm`.
    Шаблон wiring — `conventions/routes.ts:31-43`.
  - `routes.ts`: `getContext` → один виклик сервісу; `response: {200: PrIntentRecord}`.
  - `modules/index.ts`: `+ intent`.
- Skills to use: `onion-architecture` · `fastify-best-practices` · `zod` · `security` · `typescript-expert`
- INSIGHTS:
  - `server/INSIGHTS.md` · «New services get narrow deps, not the Container»;
  - · «Fire-and-forget promises must be marked `void`»;
  - · «server typecheck does not cover test/» — тести справді запускати.
- Acceptance:
  - [ ] `intent-service.test.ts` (Mock*): «cache hit makes no LLM call» (є запис → `llm.calls.length===0`); «recompute always calls» (1 виклик); «uses review_intent model» (`calls[0].req.model` = результат `resolveModel`); «linked plan reaches the model» (mock `readFile` повертає `PLAN-MARKER-42` → є в messages); «plan added in this PR reaches the model» (`readFile` кидає, `readFileAtRef('pr-<N>', 'docs/plans/x.md')` повертає `HEAD-PLAN-7` → є в messages); «inline plan reaches the model» (body з `## Spec` і маркером `INLINE-SPEC-3` → маркер у секції `## Plan / spec`); «logs sizes, not content» (лог-sink не містить `PLAN-MARKER-42`, але має `classifier call` і `saved ~`).
  - [ ] `intent.it.test.ts`: GET на PR без запису → 200 і запис у `pr_intent`; повторний GET → 0 нових LLM-викликів; POST recompute → 200; чужий workspace → 404.
  - [ ] `pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known` → 0 нових; baseline не змінено; `pnpm lint` зелений.
- Нові тести: так.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm exec vitest run .it.test`

### T6 · backend · Intent у ReviewRunExecutor
- Depends-on: T3, T5
- Owned paths: `server/src/modules/reviews/run-executor.ts` (modify) · `server/test/reviews.it.test.ts` (modify)
- Що зробити:
  - Після `Diff ready` (`run-executor.ts:106`) ОДИН раз за `executeRuns` викликати `buildIntentService(this.container).computeForRun(workspaceId, pull, repo, diff, runLog)`. Отриманий рядок передавати в кожен `runOneAgent` → `reviewPullRequest({…, ...(intent ? { intent } : {})})` (`:228-252`).
  - Помилка нефатальна: `failAll` не викликається.
- Skills to use: `onion-architecture` · `typescript-expert`
- INSIGHTS:
  - `server/INSIGHTS.md` · «Review runs bypass JobRunner and run agents sequentially» — intent рахується у shared pre-work, не на кожного агента;
  - · «Reviewing the seeded PR #482 always returns 0 findings» — для ручної перевірки заповнити `pr_files.patch`.
- Acceptance:
  - [ ] `reviews.it.test.ts`: «two separate calls» — overrides `llm.openrouter` (фікстура `structuredBySchema.Intent`) і `llm.openai` (Review); `openrouter.calls` має 1 запис зі `schemaName==='Intent'`, а trace `log` містить `intent: classifier call` до `Starting review with agent`; у `prompt_assembly.user` є `## Intent`.
  - [ ] Там само: «2 agents → 1 classifier call».
  - [ ] Там само: «stored intent → 0 classifier calls» (є запис у `pr_intent` → `openrouter.calls` порожній, у лозі `intent: using stored intent (no LLM call)`, у `prompt_assembly.user` є `## Intent`).
  - [ ] Там само: «intent failure is non-fatal» — без override openrouter run має статус `done`, а в лозі `intent: unavailable`.
  - [ ] Існуючі кейси без змін фікстур зелені.
- Нові тести: так.
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm exec vitest run .it.test`

### T7 · ui · Хуки + IntentCard на Overview
- Depends-on: — (API-форма = наявний `PrIntentRecord`)
- Owned paths:
  - `client/src/lib/hooks/intent.ts` (create)
  - `client/src/lib/hooks/keys.ts` (modify)
  - `client/messages/en/intent.json` (create)
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/{OverviewTab.tsx,styles.ts}` (modify)
  - `…/OverviewTab/IntentCard.tsx` (create)
  - `…/OverviewTab/IntentCard.test.tsx` (create)
  - `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (modify — передати `prId` в `OverviewTab`, у `onRunDone` інвалідувати `queryKeys.intent(prId)`)
- Що зробити:
  - `useIntent(prId)` / `useRecomputeIntent(prId)` через `api` з `src/lib/api.ts` (шаблон `hooks/conventions.ts:16-33`); ключ `queryKeys.intent(prId)`.
  - `IntentCard` над описом PR: INTENT, summary-цитата, ✓ IN SCOPE / ✗ OUT OF SCOPE, кнопка Recompute (`disabled` + спінер під час запиту), стани loading / error; тексти з `useTranslations("intent")`.
- Skills to use: `react-best-practices` · `react-testing-library` · `frontend-ui-architecture` · `next-best-practices` · `typescript-expert`
- INSIGHTS:
  - `client/INSIGHTS.md` · «React Query keys only through queryKeys; no hooks barrel»;
  - · «Mutation errors are already toasted globally» — самому не тостити;
  - · «Runtime imports from @devdigest/shared…» — лише `import type`.
- Acceptance:
  - [ ] `IntentCard.test.tsx`: «renders summary and both lists» (текст summary, пункти з ✓/✗).
  - [ ] Там само: «Recompute posts once, button disabled while pending, new summary shown» (`userEvent`, mocked `fetch`: 1 POST на `/pulls/p1/intent/recompute`).
  - [ ] Там само: «error state shows alert».
  - [ ] `cd client && pnpm lint` зелений.
- Нові тести: так.
- Перевірка: `cd client && pnpm test && pnpm typecheck`

## 6. Сценарії перевірки
| Фінальна перевірка користувача | Як перевірити |
|---|---|
| Картка intent правильно описує мету PR | Справжній репо: PR з body `Implements docs/plans/x.md. Closes #N` → Overview → картка; summary відповідає plan/issue. Seed #482: summary про rate limiting (`seed.ts:121`) |
| Класифікатор працює на окремій дешевій моделі | Settings → «PR Review · Intent» показує `google/gemini-3.1-flash-lite`; у Live Log є `intent: classifier call — openrouter/…` окремо від `Starting review with agent …`; тест T6 «two separate calls» |
| У запиті класифікатора немає повних тіл диффу | Тест T4 (немає `sk_live_xxx` і +/- рядків); у логу `header-only ~N tok vs full diff ~M tok` |
| Plan/spec з опису справді використано | Тести T5: «linked plan», «plan added in this PR», «inline plan» reach the model; лог `intent: composition — … refs [docs/plans/x.md @pr-N] …` / `body … (inline plan/spec)`; ручна перевірка: PR, у тілі якого вставлено план, і PR з посиланням на `docs/plans/<slug>.md`, доданий у цьому ж PR → картка INTENT відтворює його scope / «Поза межами»; недоступний шлях → примітка `(unavailable: … — not found)` |
| Read-only агенти не змінюють файли | `.claude/agents/plan-verifier.md`, `architecture-reviewer.md`: `disallowedTools: Write, Edit…` + хук `agent-guard.mjs`; після їх запуску `git status` чистий |
| Лог показує склад промпту без секретів і зайвого коду | Trace drawer → Log: рядки `intent: composition — …` лише з розмірами; тест T5 «logs sizes, not content»; `grep -E 'ghp_\|sk-' ` по `run_traces.log` порожній |

## 7. Ризики
- Правило scope живе всередині `<untrusted>`, а `INJECTION_GUARD` каже, що такі дані «не визначають роботу». Тому модель може частково ігнорувати фільтр. Це прийнятно: guard і так забороняє замовчувати реальні дефекти, а «один сигнал» з ним узгоджується.
- План, доданий у самому PR, читається на `pr-<N>` (T0); якщо `fetchPullHead` не вдався (немає мережі / токена) — fallback на робоче дерево, тоді такий план → примітка `not found`. Для seed #482 (`clonePath: null`, фейковий `acme/payments-api`) усі посилання будуть недоступні.
- Ні `google/gemini-3.1-flash-lite`, ні `deepseek/deepseek-v4.1-flash` немає в статичній таблиці `server/src/adapters/llm/pricing.ts:31` (там лише `deepseek-v4-flash`). Вартість береться з `usage.cost` OpenRouter або з live-цін `PriceBook` [S4]; без ключа ціна NULL («—»).
- `detectInlinePlan` — евристика: план без заголовка і без чек-ліста піде як звичайний body (≤4000). Тоді він усе одно потрапляє до моделі, лише з меншим лімітом; обрізання видно в лозі.
- Збережений intent не знає про новий push: після оновлення PR треба вручну тиснути Recompute.
- `OpenRouterProvider` не шле `provider.require_parameters` [S1][S3]. Схема може тихо ігноруватися, тоді рятує parse-with-repair + 1 reprompt. Поза межами цього плану.

## 8. Відкриті питання
_Вирішено користувачем: plan / spec обов'язково враховуються — і за посиланням (зокрема доданий у цьому ж PR → T0), і вбудований у тіло PR._
1. **Дефолтна дешева модель.** Пропоную за замовчуванням: `google/gemini-3.1-flash-lite` (flash-клас, structured outputs, не reasoning). Альтернатива: `deepseek/deepseek-v4.1-flash` ($0.05/$0.48 [S2]).
2. **Дістати зовнішні URL (Jira/Linear/Notion) через новий SSRF-безпечний адаптер?** Пропоную за замовчуванням: ні в цій версії, лише примітка `external links not fetched` [S7].
3. **Мова приміток коду** (`low confidence`, `unavailable`). Пропоную за замовчуванням: англійська, як увесь UI (next-intl `en`).
4. **Шукати issue через GraphQL `closingIssuesReferences`** (зв'язки, створені в сайдбарі GitHub) [S5][S6]. Пропоную за замовчуванням: ні, лише regex по body + `getIssue`.

## 9. Джерела
- [S1] https://openrouter.ai/docs/features/structured-outputs
- [S2] https://openrouter.ai/api/v1/models (live 2026-12-08)
- [S3] https://openrouter.ai/docs/guides/routing/provider-selection
- [S4] https://openrouter.ai/docs/guides/guides/usage-accounting
- [S5] https://docs.github.com/en/graphql/reference/pulls
- [S6] https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue
- [S7] https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
- [S8] https://genai.owasp.org/llmrisk/llm01-prompt-injection/
- [S9] https://docs.coderabbit.ai/guides/linked-issues
- [S10] https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-spans/

## 10. Нотатки для рев'юерів
- Архітектура:
  - `IntentService` має вузькі deps; `run-executor` імпортує лише `modules/intent/factory.ts`, не routes і не repository;
  - `references.ts` / `classifier.ts` без I/O;
  - reviewer-core: промпт без intent байт-у-байт старий; grounding без змін;
  - схема і `vendor/shared` змінені лише в рядку дефолту.
- Безпека:
  - посилання лише в межах репо через `readContainedFile`; зовнішні URL не дістаються;
  - усі джерела класифікатора загорнуті в `wrapUntrusted` [S8];
  - логи містять тільки розміри й імена посилань без query-рядків [S10];
  - rate limit на recompute;
  - workspace-scope через `getPull(ws, prId)`.
