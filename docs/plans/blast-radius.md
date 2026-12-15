# Development Plan: Blast Radius — завершення фічі
Статус: READY · Дата: 2026-12-15 · Slug: blast-radius · Гілка: `feat/blast-radius` (поверх `feat/devdigest-mcp`)

> **Затверджено користувачем 2026-12-15:** план T1–T6, додавання у `@devdigest/shared` (точний текст — §4) і T7 (виправлення Resync).
> Це лише нові схеми: існуючі контракти не змінюються. Міграцій, нових залежностей і викликів моделі немає.
> T3 від контракту не залежить.

## 1. Мета і definition of done
Картка BLAST RADIUS на Overview показує чесну карту впливу PR з готового індексу: символи → callers → endpoints/crons,
з посиланнями на точний рядок, явним станом індексу, графом і попередніми PR. MCP-інструмент віддає ті самі числа.
Базовий роут, картка й інструмент уже працюють — їх розширюємо, а не переписуємо.

| # | Вимога | Задачі |
|---|---|---|
| 1 | Лічильники symbols, callers, endpoints, crons | T4 |
| 2 | Endpoints і crons під кожним символом, окремими чипами | T4 |
| 3 | Callers видно одразу; рядок згортається, `aria-expanded` | T4 |
| 4 | `file:line` відкриває рядок на GitHub на `last_indexed_sha`, не на head PR | T1, T2, T4 |
| 5 | Бейдж неповного індексу з причиною; «немає callers» ≠ «не проіндексовано» | T2, T4 |
| 6 | MCP = ті самі числа, endpoints/crons на символ, degraded/reason, явне обрізання | T6 |
| 7 | `degraded` + `reason` у відповіді, відповідь проходить Zod-контракт | T1, T2 |
| 8 | Ліміт callers на символ — на сервері, `callers_total` точний, «showing N of M» | T2, T4 |
| 9 | Один структурований рядок логу на запит, без вмісту коду | T2 |
| 10 | Unit-тести групування | T2 |
| 11 | Вигляд дерева й лічильників як на дизайні | T4 |
| 12 | Перемикач Tree/Graph, SVG-граф без залежностей | T5 |
| 13 | Сортування за rank; символи без callers — за одним розкриттям у кінці | T2, T4 |
| 14 | Resync біля бейджа з обмеженим очікуванням | T4 |
| 15 | «Prior PRs touching these files» окремим роутом | T3, T5 |
| 16 | Увесь текст UI — у `messages/en/blast.json` | T4, T5 |
| 17 | Resync лікує неповний індекс, навіть якщо код не змінився | T7 |
| — | Intent і решта Overview не регресують | T4, T5 |

## 2. Джерела
- Spec: — (вимоги із завдання). Попередній план: `docs/plans/pr-overview.md` (T3/T6, виконано спрощено).
- AGENTS.md rules: дві копії shared редагувати однаково; ESM-імпорти з `.js`; модуль сервера = плагін + рядок у `modules/index.ts`; зовнішній світ лише через адаптери за DI; тест із `test/helpers/pg.ts` = `*.it.test.ts`; клієнт ходить в API лише через `src/lib/api.ts`; `components/` і `lib/` не імпортують з `app/`; MCP — `npm`, `fetch` лише в `src/http/client.ts`, бюджет `tools/list` ≤ 5000 символів.

### Факти з коду, на яких стоїть план
- Фасад зі статусом `partial` повертає `degraded: false` (`repo-intel/service.ts:393`), тож причину виводимо зі стану індексу, а не з результату фасаду.
- `maxCallers` фасаду ріже **всіх** callers разом (`service.ts:395`) — лишаємо `Infinity`, ріжемо по символу у своєму helper.
- «Caller» = унікальна пара (файл, охоплюючий символ) на змінений символ (`service.ts:370`), не кожне місце виклику.
- Якщо повна індексація вийшла за час, граф не будується (`pipeline/full.ts:213`): при `partial` callers може бути 0, хоча вони є. Текст «немає callers» у цьому стані має бути іншим.
- `resyncRepo` при незмінному sha лише оновлює `updated_at` (`pipeline/incremental.ts:97`): `partial` лишається `partial`. При `no_clone` / `sync_failed` рядок стану взагалі не змінюється. Див. §6.
- Endpoints/crons відомі **на файл caller**, а не на символ. Щоб граф не малював вигаданих ребер, контракт має `file_facts`.
- `QueryCache.onError` показує тост на кожну 5xx (`client/src/lib/providers.tsx:36`), а `ConfigError` = 500, `ExternalServiceError` = 502: без винятку «тихий» блок історії тостив би помилку.

## 3. Задачі
| ID | Type | Depends-on | Можна паралельно з |
|---|---|---|---|
| T1 | backend (контракт, обидві копії) | — | T3 |
| T2 | backend | T1 | T3, T4, T5, T6 |
| T3 | backend | — | T1, T2, T4, T5, T6 |
| T4 | ui | T1 | T2, T3, T6 |
| T5 | ui | T4 | T2, T3, T6 |
| T6 | backend (devdigest-mcp) | T1 | T2, T3, T4, T5 |
| T7 | backend (repo-intel) | — | усі |

```mermaid
flowchart LR
  T1[T1 contract PrBlast] --> T2[T2 server blast route]
  T1 --> T4[T4 ui tree, badge, resync]
  T1 --> T6[T6 MCP tool]
  T4 --> T5[T5 ui graph and prior PRs]
  T3[T3 server prior PRs route]
```

Типи T5 і T6 не потребують T2/T3, але жива перевірка (наприкінці §3) — лише після всіх задач.

### T1 · backend · Новий контракт `PrBlast` в обох копіях shared
- Depends-on: —
- Owned paths: `server/src/vendor/shared/contracts/brief.ts` (modify) · `client/src/vendor/shared/contracts/brief.ts` (modify) · `server/test/contracts.test.ts` (modify)
- Що зробити: вставити блок із §4 дослівно одразу після `export type BlastRadius = …` (`brief.ts:44`) в обидві копії. Інших рядків не чіпати. У `contracts.test.ts` — новий `it('PrBlast')`: валідний зразок проходить і `PrBlast`, і `BlastRadius`; без `callers_total`, без `degraded` та з `reason: 'other'` — відхиляється; `reason: null` і `indexed_sha: null` — проходять.
- Skills to use: `zod` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «@devdigest/shared copies still drift; no CI sync check» — правити обидві копії однаково, інший дрейф не лагодити. · «server typecheck does not cover test/ and scripts/» — тест перевіряти запуском.
- Acceptance:
  - [ ] `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` (з кореня) — порожньо.
  - [ ] `git diff --numstat -- server/src/vendor/shared client/src/vendor/shared` — рівно два файли, 0 видалених рядків.
  - [ ] `pnpm exec vitest run test/contracts.test.ts` — зелений, з новим кейсом.
- Нові тести: так — кейс `PrBlast`
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && cd ../client && pnpm typecheck`

### T2 · backend · `GET /pulls/:id/blast` віддає `PrBlast`
- Depends-on: T1
- Owned paths: `server/src/modules/blast/helpers.ts` (modify) · `server/src/modules/blast/service.ts` (modify) · `server/src/modules/blast/routes.ts` (modify) · `server/test/blast-service.test.ts` (modify) · `server/test/blast.it.test.ts` (create)
- Що зробити:
  - `helpers.ts` (без I/O):
    - `BlastInput.callers[]` отримує `rank: number`.
    - `blastReason(indexEnabled, state): BlastDegradedReason | null` — прапор вимкнено → `flag_off`; `full` → `null`; `partial` → `index_partial`; `failed` → `state.degradedReason ?? 'index_failed'`; `degraded` → `state.degradedReason ?? 'no_data'`.
    - `toPrBlast(result, { reason, indexedSha, maxCallersPerSymbol }): PrBlast` замінює `toBlastRadius`. Один запис `downstream` на **ім'я** символу (як зараз). Caller, чий файл оголошує цей символ, відкидається. Callers сортуються: rank спадно → file → line. `callers_total`, `endpoints_affected`, `crons_affected` рахуються з усіх callers, і лише потім список ріжеться. `file_facts` — файли з показаних callers, де є endpoints або crons, без повторів.
    - Порядок `downstream`: символи з callers — завжди перед символами без; далі max rank callers спадно → `callers_total` спадно → ім'я.
    - `summary`: «N changed symbols, M callers.» з тих самих чисел (M = сума `callers_total`); при `index_partial` додати речення, що індекс неповний і callers може бути більше. Порожні стани: `NO_SYMBOLS`, для непридатного індексу — свій текст на кожну причину (`Record` за причиною).
  - `service.ts`: `getIndexState` у deps повертає `{ status; lastIndexedSha; degradedReason? }`; `MAX_CALLERS_PER_SYMBOL` імпортувати з `../repo-intel/constants.js`. Фасад і далі викликати з `maxCallers: Infinity`; без придатного індексу фасад не викликати. Якщо фасад усе ж повернув `degraded: true` (індекс зник між запитами) — віддати порожню карту з його `reason ?? 'no_data'`. `indexed_sha = lastIndexedSha || null`.
  - Лог: `get(workspaceId, prId, log: BlastLog)`, `BlastLog = { info(fields: object, msg: string): void }`; роут передає `req.log`. Рівно один запис на успішний запит: `event: 'blast_radius'`, `pr_id`, `repo_id`, `index_status`, `index_read` (чи викликано фасад), `indexed_sha`, `reason`, `symbols`, `callers`, `endpoints`, `crons`, `duration_ms`. Без імен символів, шляхів і endpoints.
  - `routes.ts`: `response: { 200: PrBlast }`; без інших змін.
  - `blast.it.test.ts` за зразком `test/smart-diff.it.test.ts:14`: для PR #482 вставити рядки `repoIndexState`, `symbols`, `references` (з `declFile`), `fileRank`, `fileFacts`.
- Skills to use: `onion-architecture` · `zod` · `fastify-best-practices` · `drizzle-orm-patterns` (лише фікстури it-тесту) · `security` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «Evidence lines need the commit on the row, not on the repo» — sha індексу їде у відповіді поруч із рядками. · «New services get narrow deps, not the Container» — розширити наявний deps-об'єкт. · «Layer boundaries are CI-checked with a shrink-only baseline» — з `repo-intel` брати лише `constants.ts`/`types.ts`. · «implementer-guard denies depcruise when the command has `2>&1`» — без перенаправлень. · «A skipped *.it.test.ts is not a pass — check Docker latency». · `repo-intel/INSIGHTS.md` — застосовних немає.
- Acceptance:
  - [ ] `pnpm exec vitest run test/blast-service.test.ts` — зелений; кейси: плаский список → групи; файл оголошення не серед власних callers; 25 callers → 20 у списку, `callers_total: 25`, а endpoint 25-го caller присутній; порядок за rank, без callers — у кінці; однойменні символи злиті; `file_facts` без повторів; `partial` → `degraded: true`, `index_partial`, callers є; таблиця причин `flag_off` / `index_failed` / `no_data`, де фасад не викликано; чужий PR → NotFound.
  - [ ] Тест логу: рівно один запис, а `JSON.stringify` запису не містить імені символу, шляху чи endpoint фікстури.
  - [ ] `pnpm exec vitest run test/blast.it.test.ts` — passed, 0 skipped: `partial` → 200 і `PrBlast.parse` проходить; без рядка стану → `no_data` і порожні списки; невідомий uuid → 404.
  - [ ] depcruise — 0 нових порушень; `git status --short` не показує `.dependency-cruiser-known-violations.json` і `src/modules/repo-intel`.
- Нові тести: так — розширений `blast-service.test.ts`, новий `blast.it.test.ts`
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm lint && pnpm exec vitest run test/blast.it.test.ts && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known`

### T3 · backend · `GET /pulls/:id/history` — змерджені PR, що чіпали ті самі файли
- Depends-on: —
- Owned paths: `server/src/adapters/github/pr-history.ts` (create) · `server/src/adapters/mocks.ts` (modify) · `server/src/platform/container.ts` (modify) · `server/src/modules/pr-history/constants.ts` (create) · `server/src/modules/pr-history/helpers.ts` (create) · `server/src/modules/pr-history/service.ts` (create) · `server/src/modules/pr-history/routes.ts` (create) · `server/src/modules/index.ts` (modify) · `server/test/pr-history.test.ts` (create) · `server/test/pr-history.it.test.ts` (create)
- Що зробити:
  - Порт і адаптер в одному файлі, як `adapters/archive/index.ts` (`GitHubClient` у `vendor/shared` не чіпати):
    `PrHistoryReader.mergedPrsTouching(repo: RepoRef, q: { baseBranch: string; paths: string[]; commitsPerFile: number }): Promise<TouchingPr[]>`, де `TouchingPr = { path; number; title; author; mergedAt }` — по рядку на пару (файл, PR).
  - `OctokitPrHistoryReader`: **один** GraphQL-запит. `repository(owner, name) { nameWithOwner ref(qualifiedName: $ref) { target { ... on Commit { f0: history(first: $commits, path: $p0) { nodes { associatedPullRequests(first: $prs) { nodes { number title mergedAt author { login } repository { nameWithOwner } } } } } … } } } }`. Текст запиту залежить лише від кількості файлів; owner, name, `refs/heads/<base>`, шляхи й ліміти — тільки GraphQL-змінні. Відкинути PR без `mergedAt` і PR з іншого репозиторію (форки). `ref: null` → `[]`; автор `null` → `ghost`; порожні `paths` → `[]` без запиту. `withRetry(…, { retries: 1 })` + `withTimeout` (15 с), як в `octokit.ts:36`. Функцію `graphql` приймати другим аргументом конструктора (за замовчуванням — з Octokit), щоб тестувати без мережі.
  - `container.ts`: `async prHistory(): Promise<PrHistoryReader>` за зразком `github()` (`:187`) — override, кеш, `ConfigError` без токена; override `prHistory` у `ContainerOverrides`; скидання в `invalidateSecretCaches`. `mocks.ts`: `MockPrHistoryReader` із записом викликів.
  - Модуль: `constants.ts` — `MAX_HISTORY_FILES = 10`, `COMMITS_PER_FILE = 10`, `MAX_PRIOR_PRS = 10`. `helpers.ts`: `pickPaths(files, max)` (найбільше additions + deletions, далі шлях) і `toPrHistory(rows, { excludeNumber, limit })` — групує за номером, `files_overlap` без повторів, `merged_at` спадно, `notes: ''`, сам PR виключено.
  - `service.ts`: deps `{ repo: { getPull; getPrFiles; getRepo }, reader: () => Promise<PrHistoryReader> }`. Чужий PR → `NotFoundError`; PR без файлів → `{ history: [] }` без звернення до GitHub; `AppError` пробросити; решту → `ExternalServiceError('Could not load pull request history from GitHub')` без деталей і один `log.warn` лише з `pr_id`, HTTP-статусом і назвою помилки.
  - `routes.ts`: `response: { 200: PrHistory }`, rate limit 30/хв, `getContext` → один виклик сервісу. Рядок у `modules/index.ts`.
- Skills to use: `onion-architecture` · `security` · `fastify-best-practices` · `zod` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «New services get narrow deps, not the Container» — `reader` передавати функцією. · «Layer boundaries are CI-checked with a shrink-only baseline» — адаптер не імпортує `modules/`, ліміти йдуть аргументом. · «implementer-guard denies depcruise when the command has `2>&1`». · «A skipped *.it.test.ts is not a pass — check Docker latency». · «server typecheck does not cover test/ and scripts/».
- Acceptance:
  - [ ] `pnpm exec vitest run test/pr-history.test.ts` — зелений; адаптер: один виклик `graphql` на 3 файли, шлях `a") { x } #.ts` є у змінних і відсутній у тексті запиту; незмерджені й чужого репозиторію PR відкинуто; `ref: null` → `[]`. Helper: групування, виключення самого PR, порядок, ліміт 10. Сервіс: 30 файлів → передано 10 найбільших; помилка `reader` → 502 без тексту оригіналу.
  - [ ] `pnpm exec vitest run test/pr-history.it.test.ts` — passed, 0 skipped: мок → 200 і валідний `PrHistory`; без токена (`MockSecretsProvider({})`) → `config_error`, а `GET /pulls/:id/blast` того ж PR — 200; невідомий uuid → 404.
  - [ ] `git diff --stat -- src/vendor/shared src/adapters/github/octokit.ts` — T3 цих файлів не змінює.
  - [ ] depcruise — 0 нових порушень, baseline не змінено.
- Нові тести: так — unit і it
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm lint && pnpm exec vitest run test/pr-history.it.test.ts && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known`

### T4 · ui · Картка: дерево, лічильники, стан індексу, Resync
- Depends-on: T1
- Owned paths (`OT` = `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab`): `OT/BlastCard.tsx` (delete) · `OT/BlastCard/{BlastCard,BlastStats,BlastTree,BlastSymbolRow,IndexNotice}.tsx` (create) · `OT/BlastCard/{index,helpers,constants,styles,useResyncIndex}.ts` (create) · `OT/BlastCard/{BlastCard.test.tsx,useResyncIndex.test.tsx}` (create) · `OT/OverviewTab.tsx` (modify) · `OT/OverviewTab.test.tsx` (modify) · `OT/styles.ts` (modify) · `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (modify) · `client/src/lib/hooks/blast.ts` (modify) · `client/src/lib/hooks/repo-intel.ts` (modify) · `client/messages/en/blast.json` (modify)
- Що зробити:
  - Перенести картку в папку `BlastCard/`; `blast*`-стилі — з `OT/styles.ts` у `BlastCard/styles.ts` (стилі Intent, `card`, `columns` не змінювати). `useBlast` → тип `PrBlast`.
  - `page.tsx` → `OverviewTab` → `BlastCard`: нові пропси `repoId` і `repoFullName` (`activeRepo?.full_name ?? null`, `page.tsx:87`).
  - `helpers.ts`: `blastTotals(blast)` (символи = `downstream.length`, callers = сума `callers_total`, унікальні endpoints/crons), `symbolLabel(name, kind)` (`name()` для `function` і `method`), `callerUrl(...)` → `githubBlobUrl` **лише** з `indexed_sha`.
  - `BlastStats`: іконка + жирне число + підпис: `Code`, `CornerDownRight`, `Globe`, `Clock`. `0 crons` теж показується.
  - `BlastSymbolRow`: кнопка з `aria-expanded`, спершу розгорнута; `ChevronRight`, `Icon.Code`, `name()`, праворуч «N callers» (= `callers_total`). Під нею, з вертикальною напрямною лінією: «Defined in …», callers (`MonoLink href` + ім'я), «Showing N of M callers», коли `callers.length < callers_total`; далі чипи через `Badge mono`: endpoints — `Globe`, `--accent-text` / `--accent-bg`, crons — `Clock`, `--warn` / `--warn-bg`. Довгий чип переноситься, а не розпирає картку. Без `repoFullName` або `indexed_sha` місце виклику — звичайний текст; на head PR посилання не підміняти.
  - `BlastTree`: спершу символи з callers у порядку сервера; символи без callers — за однією згорнутою кнопкою «N symbols without callers» у кінці (ім'я + файл). Ключ рядка — ім'я символу (унікальне у `downstream`).
  - Стани: індекс непридатний (`degraded`, причина не `index_partial`) → лише `IndexNotice`, без лічильників; `index_partial` → `IndexNotice` + лічильники + дерево; немає символів → `noSymbols`; символи є, callers немає → `noDownstream`, а при `index_partial` — `noDownstreamPartial` (callers можуть бути, індекс неповний).
  - `IndexNotice`: `Badge icon="AlertTriangle"` (`--warn` / `--warn-bg`) + текст причини з `Record<BlastDegradedReason, …>`; кнопка Resync — для всіх причин, крім `flag_off`.
  - `useResyncIndex(repoId, prId)` на `useRepoIntelStatus` / `useResyncRepoIntel`: запам'ятати `updatedAt` + `lastIndexedSha` **до** POST → POST → опитувати, доки одне з них не зміниться → `invalidateQueries(queryKeys.blast(prId))`. Межа `RESYNC_WAIT_MS = 150_000` (джоб має жорсткі 120 с) у `constants.ts`. Результати: `running`, `done`, `timeout` («індекс не оновився, перевірте, що репозиторій клоновано»), `notStarted` — відповідь POST з `degraded: true` (додати це поле в тип). Якщо після `done` індекс досі неповний — сказати це прямо. Таймер очищати при розмонтуванні; повідомлення — `aria-live="polite"`.
  - `blast.json`: усі рядки; `stat.crons` → ICU plural з числом, `noDownstream` → ICU plural. Ключі `view.*` і `graph.*` не чіпати.
- Skills to use: `react-best-practices` · `frontend-ui-architecture` · `react-testing-library` · `next-best-practices` · `security` · `typescript-expert`
- INSIGHTS: `client/INSIGHTS.md` · «Runtime imports from @devdigest/shared break the Next build» — лише `import type`, карта причин локальна з `satisfies Record<BlastDegradedReason, …>`. · «MonoLink without `href` is a `<button>`» — без href рендерити `<span className="mono">`; посилання не класти в кнопку рядка. · «An undefined CSS variable fails silently» — кольори лише з `vendor/ui/styles.css`. · «@testing-library/user-event is not installed» — `fireEvent`. · «React Query keys only through queryKeys; no hooks barrel» — `vi.mock` на той самий шлях, що в імпорті. · «Mutation errors are already toasted globally» — помилку POST не тостити.
- Acceptance:
  - [ ] `pnpm exec vitest run OverviewTab` — зелений, без `MISSING_MESSAGE`; сценарії: 4 лічильники; callers видно без кліку, клік → `aria-expanded="false"` і callers зникають; `href` містить `/blob/<indexed_sha>/src/app.ts#L12`; `indexed_sha: null` → посилання немає; чипи endpoint і cron — саме під своїм символом; «Showing 20 of 25 callers»; символи без callers сховані до кліку; кожна з 5 причин має свій текст; `flag_off` без Resync; `noDownstream` ≠ `noDownstreamPartial` ≠ «не проіндексовано».
  - [ ] `useResyncIndex.test.tsx` (fake timers, мок `fetch`): `updatedAt` змінився → запит blast інвалідовано, опитування спинилось; не змінився за 150 с → `timeout` і нових запитів немає; `degraded: true` → `notStarted`.
  - [ ] Наявні кейси Intent, «failed card does not take the other one down» і Description лишаються зеленими без послаблення перевірок.
  - [ ] `grep -rnE "#[0-9a-fA-F]{3,8}\b" "src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/BlastCard" --include=styles.ts` — порожньо.
- Нові тести: так — `BlastCard.test.tsx`, `useResyncIndex.test.tsx`
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint && pnpm build`

### T5 · ui · Граф і «Prior PRs touching these files»
- Depends-on: T4
- Owned paths: `OT/BlastCard/graph-layout.ts` (create) · `OT/BlastCard/graph-layout.test.ts` (create) · `OT/BlastCard/BlastGraph.tsx` (create) · `OT/BlastCard/PriorPrs.tsx` (create) · `OT/BlastCard/PriorPrs.test.tsx` (create) · `OT/BlastCard/{BlastCard.tsx,BlastCard.test.tsx,constants.ts,styles.ts}` (modify) · `OT/OverviewTab.test.tsx` (modify) · `client/src/lib/hooks/pr-history.ts` (create) · `client/src/lib/hooks/keys.ts` (modify) · `client/src/lib/providers.tsx` (modify) · `client/src/lib/providers.test.tsx` (create) · `client/messages/en/blast.json` (modify)
- Що зробити:
  - `graph-layout.ts` — чиста `layoutBlastGraph(blast, limits)` → `{ nodes, edges, width, height, shown, total }`. Три колонки: символ → caller → endpoint/cron. Ліміти в `constants.ts`: 10 символів, 4 callers на символ, 20 endpoints + crons разом (≤ 70 вузлів). Символи без callers не входять. Caller = один вузол на (файл, ім'я), навіть коли веде до кількох символів; endpoint і cron — по одному вузлу. Ребра caller → endpoint/cron — **лише** з `file_facts` файлу цього caller. Ребро — крива `C` з контрольними точками посередині між колонками. `shown` / `total`: символи, зв'язки символ–caller, endpoints + crons; `total` дорівнює числам у `BlastStats`.
  - `BlastGraph.tsx`: SVG `role="img"` з `aria-label` (назва + кількості), фіксована ширина в контейнері з `overflowX: auto` і `tabIndex={0}`; обрізані підписи з `<title>`; легенда з 4 типів; примітка з числами `shown` / `total`, коли щось не показано. Без посилань усередині: дерево — доступна альтернатива.
  - Перемикач Tree/Graph — у `right` компонента `SectionLabel`: дві `Button kind="tertiary" size="sm"` з `active` і `aria-pressed`; за замовчуванням Tree; видно лише коли є хоч один caller.
  - `hooks/pr-history.ts`: `usePrHistory(prId)` → `GET /pulls/:id/history`, ключ `queryKeys.prHistory`, `retry: false`, `staleTime` 5 хв, `meta: { quiet: true }`. `providers.tsx`: `QueryCache.onError: (err, query)` виходить, коли `query.meta?.quiet === true`; `MutationCache` не чіпати.
  - `PriorPrs.tsx` — унизу картки, окремо від стану індексу (видно й тоді, коли репозиторій не проіндексовано): кнопка з `aria-expanded` і числом, спершу згорнута; рядок — `#N` (посилання `githubPrUrl`), назва, автор, дата `merged_at` (перші 10 символів), кількість спільних файлів з переліком у `title`. Підказка: показано останні змерджені PR за найбільш зміненими файлами. Порожньо → `history.empty`. Помилка → один приглушений рядок: `ApiError.code === "config_error"` → «додайте GitHub-токен у Settings», інакше `history.unavailable`.
  - `blast.json`: додати `history.*`, нові `graph.*`; `view.tree` / `view.graph` — «Tree» / «Graph».
- Skills to use: `react-best-practices` · `frontend-ui-architecture` · `react-testing-library` · `next-best-practices` · `security` · `typescript-expert`
- INSIGHTS: `client/INSIGHTS.md` · «Button `active` works only with kind="tertiary"». · «An undefined CSS variable fails silently» — `fill` / `stroke` лише з наявних змінних, подивитись у браузері. · «React Query keys only through queryKeys; no hooks barrel». · «@testing-library/user-event is not installed». · «Full `pnpm test` under heavy load fails unrelated suites» — спершу перезапустити файл окремо.
- Acceptance:
  - [ ] `graph-layout.test.ts`: три колонки зліва направо, вузли однієї колонки не накладаються; спільний caller — один вузол і два ребра; caller без `file_facts` не має ребра до endpoint; 40 символів × 20 callers → ≤ 70 вузлів і `shown < total`; однаковий вхід → однаковий вихід.
  - [ ] `BlastCard.test.tsx`: «Graph» показує `role="img"` з назвою й ховає дерево, «Tree» повертає; `aria-pressed` коректний; без callers перемикача немає; при обрізанні видно примітку.
  - [ ] `PriorPrs.test.tsx`: число видно до розгортання; список і `href` PR; порожній стан; `config_error` і 502 → різні приглушені тексти, `role="alert"` немає.
  - [ ] `providers.test.tsx`: 500 у запиті з `meta.quiet` → `notify.error` не викликано; без `meta` → викликано.
  - [ ] `OverviewTab.test.tsx`: помилка історії не прибирає blast, Intent і Description.
  - [ ] `git diff -- package.json pnpm-lock.yaml` — порожньо.
- Нові тести: так — чотири файли вище
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint && pnpm build`

### T6 · backend · MCP `get_blast_radius` = та сама карта
- Depends-on: T1
- Owned paths: `devdigest-mcp/src/tools/get-blast-radius.ts` (modify) · `devdigest-mcp/src/api.ts` (modify) · `devdigest-mcp/src/http/client.ts` (modify) · `devdigest-mcp/test/get-blast-radius.test.ts` (modify) · `devdigest-mcp/test/helpers/fake-api.ts` (modify)
- Що зробити:
  - `getBlast(): Promise<PrBlast>`, у `client.ts` парсити схемою `PrBlast`; фабрика `blastRadius()` у `fake-api.ts` → `PrBlast.parse` з новими полями.
  - `totals`: `changed_symbols = downstream.length`, `callers` = сума `callers_total`, endpoints і crons — унікальні. Ті самі числа, що в картці й у `summary`.
  - `symbols[]`: `callers_total` з API, плюс `endpoints` і `crons` символу (≤ 5 кожного). Порядок сервера зберегти. Верхні `endpoints` / `crons` і чинні ліміти 10 / 5 / 20 лишити.
  - Нові поля: `degraded`, `reason` (`z.string().nullable()` у Zod 4, без імпорту shared-enum), `indexed_sha`, `truncated: boolean`. Коли щось обрізано — у `hint` речення з числами «показано / всього».
  - `hint` за станом: `index_partial` → callers може бути більше; `flag_off` → індекс вимкнено; інші причини → карта невідома, натиснути Resync у картці PR; індекс повний, але символів немає → PR не змінює проіндексованих символів (не згадувати індексацію). Кілька підказок — один рядок.
  - `description`, `annotations`, порядок «`getPull` перед `getBlast`» і шлях помилок (`resolveRepo`, `resolvePull`, `handle`) не змінювати.
- Skills to use: `zod` · `typescript-expert` · `security`
- INSIGHTS: `devdigest-mcp/INSIGHTS.md` · «vitest alias gives shared files Zod 3 (A7 confirmed)» — `PrBlast` лише парсить у `client.ts`, у Zod 4-схему не вкладати. · «implementer-guard blocks the whole command on `npx`» — лише `npm test` / `npm run typecheck`. · «SDK v2.5 adds the text block itself (A1 confirmed)» — `outputSchema` має точно збігатися з результатом.
- Acceptance:
  - [ ] `npm test` — зелений; у `get-blast-radius.test.ts`: 12 символів × 8 callers → 10 × 5, `totals.changed_symbols: 12` (не 1), `truncated: true` і числа в `hint`; `callers_total: 25` при 20 у відповіді API → `totals.callers: 25`; endpoints/crons під своїм символом; `index_partial` і `no_data` → `degraded: true`, `reason`, різні `hint`, не `isError`; повна відповідь без обрізання → `truncated: false` і без `hint`; невідомий PR → `isError` з корисним текстом.
  - [ ] `test/server.test.ts` зелений без змін (описи, анотації, бюджет 5000).
- Нові тести: так — кейси в наявному файлі
- Перевірка: `cd devdigest-mcp && npm test && npm run typecheck`

### T7 · backend · Resync перебудовує неповний індекс
- Depends-on: —
- Owned paths: `server/src/modules/repo-intel/service.ts` (modify) · `server/test/repo-intel-resync.test.ts` (modify)
- Що зробити: у `RepoIntelService.resyncRepo` після успішного `git.sync` прочитати `tryGetIndexState`; якщо рядок є і його статус не `full` — `runFullIndex`, інакше як зараз `runIncremental` (він сам робить повний прохід, коли рядка немає). Оновити коментар методу. `runIncremental` і автоматичний refresh не змінювати: репозиторій, що завжди `partial` (занадто великий), не має переіндексовуватися на кожному refresh.
- Skills to use: `onion-architecture` · `typescript-expert`
- INSIGHTS: `server/src/modules/repo-intel/INSIGHTS.md` · «Persist symbols with the atomic replace methods» — не обходити пайплайн.
- Acceptance:
  - [ ] Тест: `partial` + незмінний sha → повна індексація, статус стає `full`.
  - [ ] Тест: `full` + незмінний sha → без переіндексації (наявна поведінка).
  - [ ] Наявні тести `repo-intel-resync.test.ts` та `indexer-pipeline.test.ts` зелені.
- Нові тести: так — unit
- Перевірка: `cd server && pnpm exec vitest run test/repo-intel-resync.test.ts test/indexer-pipeline.test.ts && pnpm typecheck && pnpm lint`

### Жива перевірка після всіх задач (головна сесія, не implementer)
Перезапустити API і клієнт; проіндексований репозиторій, один PR: числа в картці = `summary` роуту = `totals` MCP; клік на caller відкриває правильний рядок на GitHub; у логу API рівно один запис `blast_radius` на запит; граф на вузькому екрані гортається; без GitHub-токена картка ціла й тосту немає; обидві теми.

## 4. Контракти й схема БД
**Контракт (T1, обидві копії `contracts/brief.ts`, дослівно, після `export type BlastRadius = …`):**
```ts
/** Why the blast radius is missing or incomplete (same values as repo-intel's DegradedReason). */
export const BlastDegradedReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastDegradedReason = z.infer<typeof BlastDegradedReason>;

/** `callers` may be capped (highest rank first); `callers_total`, endpoints and crons cover all of them. */
export const PrBlastImpact = DownstreamImpact.extend({
  callers_total: z.number().int().nonnegative(),
});
export type PrBlastImpact = z.infer<typeof PrBlastImpact>;

/** Endpoints and crons declared in one caller file; links a caller to what it exposes. */
export const BlastFileFacts = z.object({
  file: z.string(),
  endpoints: z.array(z.string()),
  crons: z.array(z.string()),
});
export type BlastFileFacts = z.infer<typeof BlastFileFacts>;

/** GET /pulls/:id/blast. Assignable to BlastRadius. Line numbers are valid at `indexed_sha`, not at the PR head. */
export const PrBlast = BlastRadius.extend({
  downstream: z.array(PrBlastImpact),
  file_facts: z.array(BlastFileFacts),
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
  indexed_sha: z.string().nullable(),
});
export type PrBlast = z.infer<typeof PrBlast>;
```
Відмінність від початкового задуму — `file_facts`: без нього граф міг би лише приписати кожному caller усі endpoints символу.
Інваріант сервісу: `degraded === (reason !== null)`. `BlastRadius`, `PrHistory` і `PrBrief` не змінюються.

**БД:** — (без схеми й міграцій).

**API:** `GET /pulls/:id/blast` — лише БД, відповідь розширено; `GET /pulls/:id/history` — новий, один запит до GitHub, 30/хв.

## 5. Поза межами
- Перебудова AST чи графа імпортів на запит, будь-які виклики моделі, зміни пайплайна індексації й промптів рев'ю.
- Збереження чи кеш історії PR у БД; врахування перейменованих файлів.
- Посилання у графі, zoom, перетягування; PR Brief.
- README й docs пише `doc-writer` після реалізації: карта роутів у `server/README.md` (`/pulls/:id/history`), `devdigest-mcp/README.md` (поля `degraded`, `truncated`), опис фічі в `server/docs/` і `client/docs/`.

## 6. Ризики й відкриті питання
- **Вирішено (T7):** Resync не лікував `partial`, якщо код не змінився (`incremental.ts:97` лише оновлює час). Тепер для статусу не `full` він запускає повну індексацію. Завеликий репозиторій однаково лишиться `partial`, і UI чесно це пише.
- `no_clone` / `sync_failed` не пишуться у стан, тож UI дізнається про них лише після 150 с очікування.
- Індекс відображає гілку за замовчуванням: нових символів PR у ньому немає. Endpoints беруться з файлів callers; роут, оголошений у самому зміненому файлі, не рахується.
- Однойменні символи з двох файлів лишаються одним записом (індекс віддає лише ім'я). Наслідок правила «файл оголошення не серед callers»: виклик із файлу, що сам оголошує таке ж ім'я, відкидається.
- Чи повертає GitHub у форку PR з upstream, не перевірено — тому фільтр за `nameWithOwner`. Токену потрібен read-доступ до Contents і Pull requests.
- T6 і новий клієнт потребують оновленого API: зі старим сервером MCP відповість «the API changed».
- T2 і T3 паралельно працюють в одному пакеті: короткочасна помилка `typecheck` у чужому файлі — не привід його правити, а перезапустити пізніше.
- Знахідка поза планом: `GET /repos/:id/index-state` і `POST /repos/:id/resync` не перевіряють, що репозиторій належить workspace (`repo-intel/routes.ts:38,47`). Для локального однокористувацького режиму не терміново.

## 7. Нотатки для рев'юерів
- Архітектура: GraphQL і Octokit лише в `adapters/github/pr-history.ts`, порт там само, `GitHubClient` не змінено; адаптер не імпортує `modules/`; `blast` бере з `repo-intel` тільки константу й типи; `Container` не потрапляє у сервіси; розрахунки графа — поза React.
- Безпека: шляхи файлів, назва PR, автор і імена символів недовірені — у GraphQL лише змінними, у UI лише текстом, у URL через `githubBlobUrl` (кодує шлях). Обидва роути перевіряють PR через `getPull(workspaceId, prId)`. Токен і текст помилки GitHub не потрапляють у відповідь чи лог; лог blast — без вмісту коду.
- Чесність чисел: картка, `summary` і MCP беруть `downstream.length` та `callers_total`; обрізаний список завжди підписано; посилання ніколи не падає назад на head PR.

## 8. Відхилення від плану (рішення головної сесії під час живої перевірки)
- **T3, `pickPaths`:** спершу файли з `deletions > 0`, далі за розміром. Найбільші файли PR часто нові, історії на базовій гілці в них немає, і вони витісняли справді змінені.
- **T2, endpoints:** файли тестів (`classifyFile` зі Smart Diff) лишаються callers, але їхні запити не рахуються як endpoints. PR #318 показував 23 «endpoints», з яких справжніх 2.
- **T5, граф:** `total.symbols` — лише символи з callers, і примітка так і каже («symbols with callers»). Перемикач стоїть у рядку лічильників.
- **T4, Resync:** «Index updated.» прибрано: повідомлення видно лише тоді, коли індекс після Resync досі неповний.
