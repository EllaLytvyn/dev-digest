# DevDigest — план покращень

Аналіз від 2026-12-02 · охоплення: `client/`, `server/`, `reviewer-core/`, `e2e/`, CI.
Скіли: `frontend-ui-architecture`, `react-best-practices`, `next-best-practices`,
`fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design`, `security`.
Також враховано INSIGHTS.md кожного пакета.

Метод: пошук патернів (grep) і вибіркове читання коду, не повний аудит кожного файлу.
Кожен пункт має посилання на код. Позначка «перевірити» означає, що проблему видно з
коду, але масштаб не виміряно.

**Пріоритет:** P1 — ризик для цілісності даних або коректності · P2 — архітектура, яка
гальмує наступні майлстоуни · P3 — якість і гігієна.
**Обсяг:** S — до години · M — пів дня · L — день і більше або потрібне рішення команди.

---

## Що вже добре (не чіпати)

- **Безпека локального API:** bind на 127.0.0.1, перевірка `Host`/`Origin` проти DNS rebinding
  (`server/src/platform/local-only.ts`), helmet, CORS allowlist, rate limit, `bodyLimit`, CSP у
  `client/next.config.mjs`. Скіл `security` суттєвих зауважень не дав.
- **TypeScript** скрізь `strict` + `noUncheckedIndexedAccess`; `any` — 2 на весь сервер, 0 у client і reviewer-core.
- **Сервер:** DI-контейнер з адаптерами, Zod-схеми на роутах, модулі як Fastify-плагіни.
- **reviewer-core** справді чистий: жодних імпортів `fs`, `child_process`, `http`.
- **Клієнт:** колокація за `frontend-ui-architecture` уже є (`_components/`, `helpers.ts`,
  `constants.ts`, `styles.ts`, тести поруч); компоненти невеликі (найбільший — 259 рядків);
  `fetch` лише через `lib/api.ts`; усі `useEffect` синхронізують зовнішні системи.
- **CI** на кожен пакет; `e2e-web.yml` збирає клієнт через `next build`.

---

## P1 — цілісність даних і контрактів

### 1. Багатокрокові записи без транзакцій — M
Скіл: `drizzle-orm-patterns` (transactions). На сервері немає жодного `db.transaction(`.

| Де | Що може статися |
|---|---|
| `server/src/modules/agents/repository.ts:112` (`update` → `snapshotVersion`) | Версія агента підвищилась, а snapshot у `agent_versions` не записався → eval не відтворить конфіг. Read-then-write версії без блокування: два паралельні PATCH обчислять однаковий `nextVersion` |
| `server/src/modules/reviews/repository/run.repo.ts:78` (`deleteAgentRun`) | `reviews` видалено, `agent_runs` — ні (або навпаки) |
| `server/src/modules/repo-intel/repository.ts:246, 351, 361, 371` (`deleteAllForRepo`, `replaceEdges`, `replaceFileRank`, `replaceFileFacts`) | delete → insert окремими запитами: review, що читає repo map під час переіндексації, бачить порожній індекс, а збій посередині залишає його порожнім |

**Що зробити:** обгорнути кожну операцію в `db.transaction(async (tx) => …)`. Методи репозиторію
мають приймати `tx`. Версію агента підвищувати атомарно (`set({ version: sql\`${t.agents.version} + 1\` })`
у тій самій транзакції, що й snapshot). Для кожного випадку — `.it.test.ts`.

### 2. Дві копії `@devdigest/shared` розійшлися — S (перевірка) + L (одне джерело)
`diff -rq server/src/vendor/shared client/src/vendor/shared` → 5 файлів відрізняються
(`adapters.ts`, `contracts/eval-ci.ts`, `knowledge.ts`, `productionize.ts`, `trace.ts`).
Зона do-not-touch, тож потрібна координація.

**Що зробити:** (a) звести відмінності вручну, разом з автором контрактів; (b) додати в CI крок
`diff -rq …`, який падає при розбіжності; (c) потім вирішити, чи залишати одну копію через path alias
(як уже робить `reviewer-core/tsconfig.json`). Підводний камінь: Next не резолвить `.js`-реекспорти
(`client/INSIGHTS.md`).

### 3. Зовнішні ключі без індексів — S–M (перевірити)
Скіл: `postgresql-table-design`. Postgres не індексує FK автоматично.

| Схема | `references()` | індексів |
|---|---|---|
| `server/src/db/schema/runs.ts` | 6 | 0 |
| `server/src/db/schema/reviews.ts` | 5 | 0 |
| `server/src/db/schema/agents.ts` | 5 | 0 |
| `eval.ts` · `ci.ts` · `skills.ts` | 4 · 2 · 2 | 0 |

**Що зробити:** для FK, за якими реально фільтрують або джойнять (`agent_runs` за PR і агентом,
`reviews.run_id`, `findings` за review, `agent_versions.agent_id`), додати індекси через
`pnpm db:generate` окремою міграцією. Спершу перевірити запити через `EXPLAIN`.

---

## P2 — архітектура

### 4. Сервер: різне шарування модулів — M
Скіл: `fastify-best-practices` (routes, database). `agents`, `repos`, `reviews` мають
`routes → service → repository`. А `pulls`, `polling`, `workspace`, `settings` пишуть Drizzle
прямо в роутах (`modules/pulls/routes.ts`: 349 рядків, 23 виклики БД).

**Що зробити:** винести запити в `pulls/repository.ts` і логіку в `pulls/service.ts`, як в інших
модулях. Почати з `pulls`, бо там найбільше коду.

### 5. Дубльований sync PR і GET із побічним ефектом — M
`GET /repos/:id/pulls` (`modules/pulls/routes.ts:26`) при кожному читанні ходить у GitHub і робить
upsert. `POST /repos/:id/poll` (`modules/polling/routes.ts:20`) має власну копію того самого циклу
(див. `server/INSIGHTS.md`).

**Що зробити:** один `PullSyncService`, який викликає лише `POST /poll` (або фоновий job). GET
залишити тільки для читання. Наслідок для UX: список оновлюється кнопкою або поллінгом — узгодити.

### 6. Клієнт: спільний компонент імпортує з роута — S
Скіл: `frontend-ui-architecture` (shared → features → app).
`client/src/components/findings-summary/FindingsSummary.tsx:13-15` імпортує `countBySeverity`,
`visibleFindings`, `FILTER_SEVERITIES` і `lineLabel` з `app/repos/[repoId]/pulls/[number]/_components/…`.

**Що зробити:** перенести цю доменну логіку severity в `client/src/lib/findings.ts` (разом із тестами).
Тоді і `FindingsPanel`, і `FindingsSummary` імпортують її звідти.

### 7. Клієнт: ключі React Query як рядкові літерали — S–M
15 різних ключів (`["reviews"`, `["pr-runs"` …) і 19 викликів `invalidateQueries` розкидані по
`lib/hooks/*.ts`. Помилка в рядку означає, що кеш мовчки не оновиться.

**Що зробити:** фабрика ключів на домен (`reviewKeys.byPr(prId)` тощо) поруч із хуками домену
(TkDodo, «Effective React Query Keys»).

### 8. Review-ранни поза JobRunner і послідовно — L (рішення команди)
`server/src/modules/reviews/service.ts` (`runReview` → `void executor.executeRuns`) виконує агентів
по одному в `for`-циклі (`run-executor.ts:108`): без retry і ліміту паралельності. Після збою
відновлює лише reaper під час старту. Для M7 (multi-agent) це стане вузьким місцем.

**Що зробити:** вирішити до M7: перенести виконання в `JobRunner` (`platform/jobs.ts`) або додати
контрольовану паралельність (`p-limit`) і retry в executor.

### 9. Можливий витік пам'яті в RunBus — S (перевірити)
`server/src/platform/sse.ts` (`RunBus.complete`) видаляє лише emitter. `buffers`, `seq` і
`completed` живуть до кінця процесу (`server/INSIGHTS.md`, Open Questions).

**Що зробити:** очищати буфер через TTL після `complete`, щоб пізні SSE-клієнти ще встигли
дочитати. Додати тест.

---

## P3 — якість і гігієна

### 10. Немає лінтера в жодному пакеті — M
Немає ні ESLint, ні Biome, ні скрипта `lint`. Через це правила зі скілів ніхто не перевіряє
автоматично.

**Що зробити:** flat-config ESLint по пакетах:
- client: `react-hooks`, `import/no-cycle`, `no-restricted-imports` (заборона `@/app/**` у
  `components/` та `lib/`);
- server: `@typescript-eslint/no-floating-promises` (`void` позначатиме лише свідомі випадки).

Додати `lint` у CI. Вмикати поступово: спершу як `warn`.

### 11. Індекс як `key` у списках, що змінюються — S
Скіл: `react-best-practices` (Key Prop, CRITICAL).
- `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx:28` — `<FileCard key={i}>` → `key={f.path}`;
- `RunTraceDrawer/_components/TraceBody/TraceBody.tsx:102` — `ToolCallRow key={i}` → стабільний id
  виклику, якщо він є.

Скелетони і рядки статичного тексту можна залишити.

### 12. Ефекти, які варто переглянути — S
- `ReviewRunAccordion.tsx:52` — `eslint-disable react-hooks/exhaustive-deps`. Перевірити залежності
  або відкривати акордеон в обробнику, який задає `targetRunId`.
- `RunStatus.tsx:23` — `onDone` викликається з ефекту на переході `running → false`. Краще
  повідомляти про завершення з хука `useRunEvents` (`lib/hooks/reviews.ts`), де подія і виникає.

### 13. Next.js: немає error/not-found/loading — S
Скіл: `next-best-practices` (error handling). В `app/` лише `layout.tsx`.

**Що зробити:** додати `app/error.tsx`, `app/not-found.tsx`, `app/global-error.tsx`. Помилка
рендера зараз дає білий екран.

### 14. Barrel-файли з `export *` — S
Скіл: `frontend-ui-architecture` (boundaries). `client/src/lib/hooks/index.ts` реекспортує 5
модулів. Те саме роблять `components/app-shell`, `components/page-shell` і `components/showcase`.

**Що зробити:** імпортувати напряму з `@/lib/hooks/reviews` тощо, а `index.ts` залишити лише як
redirect на один компонент.

### 15. Глибокі відносні імпорти замість аліасу — S
`../../../../../../../lib/hooks` у `settings/…` і `pulls/[number]/_components/…`, хоча
`@/*` налаштовано і вже використовується.

**Що зробити:** замінити на `@/lib/...`. Додати lint-правило проти імпортів, що виходять
вище ніж на два рівні.

### 16. Невикористані компоненти — S (перевірити)
`client/src/components/showcase/` (259 рядків) і `components/mermaid-diagram/` ніде не
імпортуються. `mermaid` — важка залежність. Якщо вони не заготовка під майбутній майлстоун
(можливо, M5 Onboarding), видалити.

### 17. Гроші й метрики в `double precision` — S
`server/src/db/schema/ci.ts:23` і `eval.ts:34` (`cost_usd`) досі `doublePrecision`, а
`agent_runs.cost_usd` уже `numeric` (`server/INSIGHTS.md`). Вирівняти до того, як агрегації почнуть
їх об'єднувати.

### 18. reviewer-core: grounding і тести — M
- `reviewer-core/src/grounding.ts:41` (`rangeIntersects`): діапазон 1–5000 проходить, якщо зачіпає
  хоча б один рядок hunk (`reviewer-core/INSIGHTS.md`). Обмежити ширину діапазону, додати тест.
- 3 тестові файли на ~1000 рядків. Без тестів лишаються `output/to-review.ts`,
  `review/reduce.ts` і `prompt.ts`.

### 19. Два пакетні менеджери — S (задокументувати)
`reviewer-core/` і `e2e/` використовують npm (`package-lock.json`), а кореневий AGENTS.md вимагає
pnpm 10. Це свідомо (див. коментарі в CI), але в AGENTS.md не записано. Або вирівняти, або
задокументувати.

---

## Порядок виконання

1. **Спринт «дані»:** #1 транзакції, #2 перевірка розбіжності shared у CI, #3 FK-індекси, #17.
2. **Спринт «межі»:** #6, #11, #13, #15, далі #10 лінтер, щоб закріпити зроблене.
3. **Перед M2–M4:** #4 і #5 шарування сервера, #7 фабрика ключів, #14.
4. **Перед M7:** #8 виконання ранів, #9 RunBus, #18 grounding.

## Що не перевірено

- Кожен файл не читався. Індекси (#3) і витік (#9) треба підтвердити вимірюванням.
- Доступність (a11y), i18n і тести клієнта за `react-testing-library` не аналізувалися.
- Скіли `zod`, `typescript-expert` і `postgresql-table-design` застосовано лише точково.

---

## Статус виконання (2026-12-02)

| # | Статус | Примітка |
|---|---|---|
| 1 | ✅ | Транзакції в `agents`, `deleteAgentRun`, repo-intel (`replaceAllSymbols`, `replace*`), деталі PR. Тест `server/test/transactions.it.test.ts` падає на старому коді (5 паралельних змін → версія 3 замість 6) |
| 2 | ↩️ | Відкочено: контракти не змінюємо без узгодження; копії й далі розходяться, CI-перевірку прибрано |
| 3 | ✅ | Міграція `0012`: 6 індексів на FK |
| 4 | ✅ | `pulls` / `polling` → `PullsRepository` + `PullsService`; baseline depcruise 15 → 11 |
| 5 | ✅ | Один `syncFromGitHub`; GET лишився з побічним ефектом (поведінку збережено). Poll тепер теж пише `opened_at` |
| 6 | ✅ | `client/src/lib/findings.ts` |
| 7 | ✅ | `client/src/lib/hooks/keys.ts` |
| 8 | 🟰 | Рішення: код не змінюється до M7 (див. «Рішення» нижче) |
| 9 | ✅ | Буфер звільняється через 10 хв після завершення |
| 10 | ✅ | ESLint у client і server, `pnpm lint` у CI (див. «Рішення» нижче) |
| 11 | ✅ | `DiffViewer` → `key={f.path}`; решта індексів — у незмінних списках |
| 12 | ✅/➖ | Прибрано `eslint-disable` у `ReviewRunAccordion`; `RunStatus` залишено (не баг) |
| 13 | ✅ | `app/error.tsx`, `not-found.tsx`, `global-error.tsx` |
| 14 | ✅ | Видалено `lib/hooks/index.ts`; `index.ts` компонентів — лише redirect, залишено |
| 15 | ✅ | 34 імпорти → `@/` |
| 16 | ➖ | Залишено: компоненти використовуються (див. «Рішення» нижче) |
| 17 | ✅ | `ci_runs.cost_usd`, `eval_runs.cost_usd` → `numeric(14,10)` (міграція `0012`) |
| 18 | ✅ | Діапазон > 300 рядків відкидається; `reviewer-core/test/grounding.test.ts`. `reduce.ts` досі без тестів |
| 19 | ✅ | Задокументовано в кореневому `AGENTS.md` |

Міграцію `0012` застосовано до dev-бази (`pnpm db:migrate`, 13 записів у `drizzle.__drizzle_migrations`). Після завершення паралельних сесій усі перевірки прогнано повторно, усе зелене: unit 185, integration 32, reviewer-core 28, client 69, `next build`, e2e 7/7, depcruise.

## Рішення щодо відкладених пунктів (2026-12-02)

**#8. Виконання review-ранів.** Код зараз не змінюємо: багатоагентне рев'ю — це завдання M7, і
виконувати його наперед означало б виконати майлстоун замість курсу. Для M7 рекомендація така:
- лишити виконання в `RunExecutor`, а не переносити його в `JobRunner`. У `JobRunner` таймаут
  120 с і повтори всього хендлера: повтор знову викличе LLM (подвійна вартість), а в рану вже є
  власні статус, трасування, скасування і reaper;
- замінити `for` у `run-executor.ts` (`executeRuns`) на `PQueue` з обмеженою паралельністю
  (2–3; `p-queue` уже є в залежностях). Кожен агент і так має свій `runId` і сам фіксує збій;
- повторювати лише тимчасові помилки провайдера (429/5xx) через `withRetry` навколо
  LLM-виклику, а не весь ран;
- спільний `runLog` при паралельності перемежовуватиме рядки: позначати їх іменем агента.

**#10. Лінтер.** Додано ESLint 9 (flat config) і `pnpm lint` у CI (`client.yml`, `server-unit.yml`):
- client (`client/eslint.config.mjs`): правила Next.js, `react-hooks` і заборона імпортів із
  `app/` у `components/` і `lib/` (помилка). `exhaustive-deps` і `no-unused-vars` поки що як
  попередження;
- server (`server/eslint.config.mjs`): `no-floating-promises` і `no-misused-promises`. Межі шарів
  і далі перевіряє dependency-cruiser, тому дублювати їх в ESLint не треба;
- знайдено й виправлено 3 порушення: `server.ts` (`void main()`), `AddRepoView` (`<a>` → `Link`),
  `useMemo` у сторінці PR (неправильна залежність);
- reviewer-core поки без лінтера: пакет малий, чистий, і його вже перевіряють `tsc` і тести.

**#16. Невикористані компоненти.** Залишено обидва, бо в аудиті була помилка:
- `components/showcase` імпортує smoke-тест (`src/test/smoke.test.tsx`), і це задокументована
  перевірка UI-кіту (`src/vendor/ui/README.md`);
- `components/mermaid-diagram` потрібен для M5: промпт онбордингу генерує mermaid-`diagram`, а в
  контракті `knowledge.ts` є поле `diagram`.

Після цих змін усе зелене: lint, typecheck, client 69, server unit 185, `next build`, e2e 7/7.

## Відкат пункту #2 (2026-12-03)

Зведення двох копій `@devdigest/shared` відкочено: зміна контрактів — зона do-not-touch і потребує
узгодження. Файли `vendor/shared` повернуто до стану `origin/main`, а `scripts/check-shared-sync.sh`
і `.github/workflows/shared-sync.yml` прибрано, бо з розбіжними копіями ця перевірка завжди падала б.
Клієнтська копія відстає від серверної в `adapters.ts`, `contracts/eval-ci.ts`, `contracts/knowledge.ts`
і `contracts/productionize.ts`; `trace.ts` відрізняється лише коментарями. Зводити їх — окремим
узгодженим PR.
