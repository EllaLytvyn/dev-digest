# Development Plan: Smart Diff — групування файлів за роллю + findings у диффі
Статус: READY · Дата: 2026-12-08 · Slug: smart-diff · Гілка: `feat/smart-diff`

## 1. Мета і definition of done
Вкладка «Files changed» групує файли PR за роллю в порядку core → tests → wiring → docs → boilerplate
(без LLM: працює й до першого рев'ю) і показує findings останнього рев'ю просто в диффі: лічильник файлів
із findings у заголовку групи, крапка на картці файлу, коментар-finding під рядком із кольоровою смугою
та міткою severity. Перемикач «Smart order | Original order» повертає звичайний порядок GitHub.

| Вимога | Задачі |
|---|---|
| `SmartDiffRole` = `core, tests, wiring, docs, boilerplate` в обох копіях `@devdigest/shared` (лише enum) | T1, T2 |
| Чиста `classifyFile(path)` + патерни й порядок ролей у `constants.ts`, імпорт без HTTP, без LLM | T3 |
| Табличний тест path → role, написаний ПЕРШИМ, з трьома спірними кейсами | T3 |
| `GET /pulls/:id/smart-diff`: групи у фіксованому порядку, `finding_lines` зі `start_line` останнього рев'ю, `split_suggestion` мінімальний, відповідь валідується контрактом | T4 |
| 5 груп у порядку, заголовок = мітка ролі + «N files»; docs і boilerplate згорнуті за замовчуванням | T5, T7 |
| Червона крапка + число = кількість ФАЙЛІВ групи з findings, перед «N files» | T5 |
| Крапка на заголовку картки файлу (без числа) поряд із лічильником GitHub-коментарів | T6 |
| Finding-коментар під рядком `RIGHT:${start_line}` (severity, title, rationale, suggestion, Accept/Dismiss) + смуга зліва і мітка справа blocker/warning/suggestion у кольорах `SEV` | T6 |
| Findings, рядок яких не в патчі, — окремим блоком у кінці файлу (P2) | T6 |
| Finding-коментарі ховаються тим самим перемикачем, що й GitHub-коментарі (P2) | T6, T7 |
| Accept/Dismiss через `useFindingAction` (P2) | T7 |
| Перемикач Smart order / Original order | T5, T7 |
| P3: sticky-заголовок групи, згортання коментаря-finding, стан «review not run yet», оновлення лічильників після Run review без перезавантаження, рядки з `prReview.json` | T2, T5, T6, T7 |
| Клієнтські тести (Vitest + RTL) на групування та індикатори | T5, T6, T7 |

## 2. Джерела
- Spec: — (окремої специфікації немає; вимоги — з завдання, acceptance P1 перенесено дослівно в T5–T7).
- AGENTS.md rules:
  - root: `@devdigest/shared` — дві копії, редагувати однаково; ESM-імпорти з `.js`; pnpm 10 у `server/` і `client/`.
  - server: фіча = плагін `src/modules/<name>/routes.ts` + 1 рядок у `src/modules/index.ts`; Zod-схеми роутів зі shared, без ручного `.parse`; тест з `test/helpers/pg.ts` = `*.it.test.ts`.
  - client: API лише через `src/lib/api.ts`; server state через TanStack Query; `components/` і `lib/` не імпортують з `app/` (ESLint); тести — vitest + RTL з мокнутим fetch/хуками.

### Рішення за замовчуванням (прийняті планом)
1. **Окремий модуль `server/src/modules/smart-diff/`** (як `intent/`), не всередині `reviews/`: власна фіча й роут; репозиторій береться через `container.reviewRepo` (правило `no-cross-module-internals`).
2. **«Останнє рев'ю» = найновіше рев'ю КОЖНОГО агента** (`agent_id`; рядки з `agent_id = null` — одна група). Причина: «Run all» створює по рев'ю на агента — правило «тільки один найновіший рядок» загубило б findings інших агентів, а «всі рев'ю» дублювало б findings після повторних запусків. Те саме правило реалізовано на сервері (`finding_lines`) і на клієнті (коментарі під рядками) з однаковим тест-кейсом.
3. Dismissed/accepted findings **рахуються** в індикаторах і показуються приглушеними (як `FindingCard`) — тоді Accept/Dismiss не потребує інвалідації smart-diff.
4. Сервер **завжди повертає всі 5 груп** у фіксованому порядку (порожні — з `files: []`); UI **рендерить лише непорожні** групи. Порядок файлів у групі = порядок `getPrFiles` (той самий, що й у `GET /pulls/:id`).
5. Семантика патернів: патерн без `/` порівнюється з basename на будь-якій глибині (`*.lock`, `index.ts`, `README*`, `*.config.*`); патерн з `/` — з повним шляхом, де `**/` = нуль або більше сегментів; `docs/**`, `e2e/**`, `.github/**`, `.claude/**` прив'язані до кореня; **`dist/**` і `build/**` матчаться на будь-якій глибині** (як `**/dist/**`, `**/build/**`) — рішення користувача 2026-12-08. Шлях нормалізується (`\` → `/`, без префікса `./`). Без нових залежностей (жодних minimatch/picomatch).
6. Групування на клієнті: ролі та порядок — з `GET /pulls/:id/smart-diff`; patch/рядки — з `pr.files` (за `path`). Поки smart-diff вантажиться або повернув помилку — рендериться Original order (без груп).
7. Індикатори (лічильник групи і крапка файлу) — з `finding_lines` smart-diff; коментарі під рядками — з `usePrReviews` через `latestReviewFindings`.
8. Видимість коментарів: один перемикач для GitHub-коментарів і findings; початковий стан = «показано», якщо в останньому рев'ю є findings, інакше «приховано» (як зараз). Похідний стан без `useEffect`: `override ?? hasFindings`.
9. Смуга й мітка severity на рядку видимі завжди; перемикач ховає лише тіло коментаря.
10. FindingCard живе в `app/.../_components/` і не може імпортуватися з `components/diff-viewer` — робимо спрощену копію `FindingComment` у `diff-viewer/` на примітивах `@devdigest/ui` (`SeverityBadge`, `Markdown`, `Button`, `SEV`).

## 3. Задачі
| ID | Type | Depends-on | Можна паралельно з |
|---|---|---|---|
| T1 | backend | — | T2 |
| T2 | ui | — | T1, T3 |
| T3 | backend | T1 | T2, T6 |
| T4 | backend | T3 | T6, T5 |
| T6 | ui | T2 | T3, T4 |
| T5 | ui | T6 | T4 |
| T7 | ui | T4, T5 | — |

```mermaid
flowchart LR
  T1[T1 backend: enum server copy] --> T3[T3 backend: classifyFile + table test]
  T3 --> T4[T4 backend: GET smart-diff]
  T2[T2 ui: enum client copy + i18n] --> T6[T6 ui: findings in FileCard/CodeLine]
  T6 --> T5[T5 ui: role groups in DiffViewer]
  T4 --> T7[T7 ui: DiffTab hook + toggle]
  T5 --> T7
```

### T1 · backend · Розширити `SmartDiffRole` (серверна копія shared)
- Depends-on: —
- Owned paths: `server/src/vendor/shared/contracts/brief.ts` (modify — лише рядок 81) · `server/test/contracts.test.ts` (modify)
- Що зробити: у `brief.ts:81` замінити `z.enum(['core', 'wiring', 'boilerplate'])` на `z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate'])`. Нічого іншого у `vendor/shared` не чіпати (це санкціонована координована зміна контракту; T2 робить ідентичну зміну в клієнтській копії). У `contracts.test.ts` поруч із `it('SmartDiff (data.jsx DIFF)')` (рядок 107) додати `it('SmartDiffRole accepts all five roles')`: `SmartDiffRole.options` дорівнює `['core','tests','wiring','docs','boilerplate']`, `SmartDiff.parse` з групою `role: 'tests'` і `role: 'docs'` не кидає.
- Skills to use: `zod` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «@devdigest/shared copies still drift; no CI sync check» — редагувати обидві копії однаково й звіряти через `diff`; CI цього не ловить. · «server typecheck does not cover test/ and scripts/» — тест перевіряти запуском vitest, не лише `pnpm typecheck`.
- Acceptance:
  - [ ] `pnpm exec vitest run test/contracts.test.ts` — зелений, включно з `SmartDiffRole accepts all five roles`.
  - [ ] `git diff --stat -- server/src/vendor/shared` показує зміну лише `contracts/brief.ts`, 1 рядок.
- Нові тести: так — кейс у `contracts.test.ts`
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T2 · ui · Розширити `SmartDiffRole` (клієнтська копія) + i18n-рядки
- Depends-on: —
- Owned paths: `client/src/vendor/shared/contracts/brief.ts` (modify — лише рядок 81) · `client/messages/en/prReview.json` (modify)
- Що зробити:
  - `brief.ts:81` — рівно той самий рядок, що в T1.
  - У `prReview.json` → `smartDiff` додати (існуючі ключі не змінювати): `testsLabel: "Tests"`, `docsLabel: "Docs"`, `smartOrder: "Smart order"`, `originalOrder: "Original order"`, `orderLabel: "File order"`, `filesWithFindings: "{count, plural, one {# file} other {# files}} with findings"` (aria/title для червоної крапки), `fileHasFindings: "This file has review findings"`, `lineLabel: { "CRITICAL": "blocker", "WARNING": "warning", "SUGGESTION": "suggestion" }`, `outsideDiffTitle: "Findings outside the diff"`, `reviewNotRun: "Review not run yet — run a review to see findings in the diff"`, `showComments: "Show comments ({count})"`, `hideComments: "Hide comments ({count})"`, `expandGroup: "Expand {role}"`, `collapseGroup: "Collapse {role}"`, `collapseFinding: "Collapse finding"`, `expandFinding: "Expand finding"`.
- Skills to use: `zod` · `typescript-expert` · `next-best-practices` (next-intl)
- INSIGHTS: `client/INSIGHTS.md` · «@devdigest/shared is two hand-synced copies» — зміна ідентична T1. · «Runtime imports from @devdigest/shared break the Next build» — споживачі (T5) імпортують `SmartDiffRole` лише як `import type`.
- Acceptance:
  - [ ] `grep -n "SmartDiffRole = z.enum" server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` (з кореня) — обидва рядки однакові (після T1).
  - [ ] `node -e "JSON.parse(require('fs').readFileSync('messages/en/prReview.json','utf8'))"` (з `client/`) — без помилки.
  - [ ] `pnpm test && pnpm typecheck` зелені (існуючі тести не зламано).
- Нові тести: ні (рядки покриваються тестами T5–T7)
- Перевірка: `cd client && pnpm test && pnpm typecheck`

### T3 · backend · `classifyFile(path)` + константи + табличний тест (test-first)
- Depends-on: T1
- Owned paths: `server/src/modules/smart-diff/constants.ts` (create) · `server/src/modules/smart-diff/classify.ts` (create) · `server/test/smart-diff-classify.test.ts` (create)
- Що зробити:
  1. **Спочатку тест** `server/test/smart-diff-classify.test.ts`: `it.each` таблиця `[path, role]`, запустити — має впасти (модуля ще немає). Мінімум кейсів: `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `Cargo.lock` → boilerplate; `dist/index.js` → boilerplate (boilerplate раніше за wiring `index.js`); `build/out.js`, **`client/dist/x.js` → boilerplate (dist на будь-якій глибині)**, `packages/a/build/b.js` → boilerplate, `src/x.generated.ts`, `vendor/jquery.min.js` → boilerplate; **`src/__tests__/__snapshots__/x.snap` → boilerplate**; `src/a.test.ts`, `src/a.test.tsx`, `test/reviews.it.test.ts`, `src/a.spec.ts`, `server/test/helpers/pg.ts`, `tests/x.ts`, `src/__tests__/a.ts`, `e2e/specs/05-pr-diff.flow.json` → tests; **`e2e/README.md` → tests** (коментар у тесті: «стартове рішення — tests перевіряються раніше за docs, e2e/** виграє»); `src/index.ts`, `lib/index.js`, `vite.config.ts`, `tsconfig.json`, `tsconfig.build.json`, `.eslintrc.cjs`, `.env.example`, `docker-compose.dev.yml`, `.github/workflows/ci.yml` → wiring; **`.claude/skills/security/SKILL.md` → wiring** (коментар: wiring раніше за docs); `README.md`, `server/README.md`, `docs/plans/x.md`, `CHANGELOG.md`, `LICENSE` → docs; `src/config.ts` → core (коментар: `*.config.*` вимагає префікса перед `.config.`), `src/modules/reviews/service.ts`, `package.json` → core; `src\\a.test.ts` та `./src/a.test.ts` → tests (нормалізація). Окремий `it('SMART_DIFF_ROLE_ORDER is the display order')` — `['core','tests','wiring','docs','boilerplate']`.
  2. `constants.ts`: `SMART_DIFF_ROLE_ORDER: readonly SmartDiffRole[]` (порядок показу) і `CLASSIFY_RULES: readonly { role: SmartDiffRole; patterns: readonly string[] }[]` у порядку first-match-wins: boilerplate → tests → wiring → docs (core = fallback). Патерни — дослівно з завдання; `**/*.test.ts(x)` розписати як два патерни. Імпорт лише `import type { SmartDiffRole } from '@devdigest/shared'`.
  3. `classify.ts`: `export function classifyFile(path: string): SmartDiffRole` + неекспортований `matchesPattern` за семантикою з §2 п.5 (glob → RegExp, побудований один раз на рівні модуля, не на кожен виклик). Без I/O, без Fastify/Drizzle, без LLM — шар Domain (для повторного використання як prompt-prefilter). Імпорти з `.js`.
- Skills to use: `onion-architecture` (чистий domain helper) · `typescript-expert` · `security` (без `new RegExp` з невалідованого вводу — regex лише з власних константних патернів)
- INSIGHTS: `server/INSIGHTS.md` · «server typecheck does not cover test/ and scripts/» — тест перевіряти запуском. · «Layer boundaries are CI-checked with a shrink-only baseline» — `classify.ts` не імпортує нічого з outer layers.
- Acceptance:
  - [ ] Перший запуск `pnpm exec vitest run test/smart-diff-classify.test.ts` до реалізації — червоний; після — зелений, усі рядки таблиці, включно з трьома спірними кейсами.
  - [ ] `grep -E "fastify|drizzle|container|llm" server/src/modules/smart-diff/classify.ts server/src/modules/smart-diff/constants.ts` — порожньо.
- Нові тести: так — `smart-diff-classify.test.ts` (табличний)
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck`

### T4 · backend · `GET /pulls/:id/smart-diff` (helpers + service + route)
- Depends-on: T3
- Owned paths: `server/src/modules/smart-diff/helpers.ts` (create) · `server/src/modules/smart-diff/service.ts` (create) · `server/src/modules/smart-diff/routes.ts` (create) · `server/src/modules/index.ts` (modify) · `server/test/smart-diff-helpers.test.ts` (create) · `server/test/smart-diff-service.test.ts` (create) · `server/test/smart-diff.it.test.ts` (create)
- Що зробити:
  - `helpers.ts` (чисті функції):
    - `latestReviewFindings(reviews)` — вхід newest-first (як `ReviewRepository.reviewsForPull`), тип структурний `{ review: { agentId: string | null }; findings: { file: string; startLine: number }[] }[]`; бере перше (найновіше) рев'ю кожного `agentId` (null = одна група), повертає злиті findings.
    - `buildSmartDiff(files: { path; additions; deletions }[], findings: { file; startLine }[]): SmartDiff` — для кожної ролі з `SMART_DIFF_ROLE_ORDER` група (порожні включно); файли — у вхідному порядку, `role = classifyFile(path)`; `finding_lines` = відсортовані унікальні `startLine` findings з `file === path`; `split_suggestion = { too_big: false, total_lines: Σ(additions + deletions), proposed_splits: [] }`. `pseudocode_summary` не заповнювати.
  - `service.ts`: `SmartDiffService` з вузькими deps (як `IntentService`, `intent/service.ts:35`): `{ repo: { getPull(ws, prId); getPrFiles(prId); reviewsForPull(prId) } }` зі структурними slice-типами (не імпортувати `reviews/repository.ts`). `get(workspaceId, prId): Promise<SmartDiff>` → `NotFoundError('Pull request not found')` якщо PR не в workspace; інакше `buildSmartDiff(files, latestReviewFindings(reviews))`.
  - `routes.ts` за зразком `intent/routes.ts:13-29`: `new SmartDiffService({ repo: container.reviewRepo })`; `app.get('/pulls/:id/smart-diff', { schema: { params: IdParams, response: { 200: SmartDiffResponse } } }, …)` → `getContext` → один виклик сервісу. Без rate-limit override (DB-only read, без LLM).
  - `modules/index.ts`: `import smartDiff from './smart-diff/routes.js';` + `smartDiff,` у `modules`.
  - Тести: `smart-diff-helpers.test.ts` — порядок 5 груп, порожні групи присутні, `total_lines`, `finding_lines` dedup+sort, finding для файлу поза PR ігнорується, `latestReviewFindings`: агент A має 2 рев'ю → береться лише новіше, агент B — своє, `null`-агент — одне найновіше. `smart-diff-service.test.ts` — фейковий repo: NotFound для чужого PR; щасливий шлях. `smart-diff.it.test.ts` за зразком `test/reviews.it.test.ts:1-15` (seed + `app.inject`): для сідового PR #482 — 200, 5 груп у порядку, `core` містить 4 файли, `total_lines = 134`, `src/config.ts.finding_lines = [12]`, `src/api/users.ts.finding_lines = [45]`; невідомий uuid → 404.
- Skills to use: `onion-architecture` · `fastify-best-practices` · `zod` · `drizzle-orm-patterns` (лише читання через існуючий репозиторій; нових запитів немає) · `security` · `typescript-expert`
- INSIGHTS: `server/INSIGHTS.md` · «New services get narrow deps, not the Container» — deps-об'єкт, не `Container`. · «Layer boundaries are CI-checked with a shrink-only baseline» — прогнати depcruise, baseline не регенерувати. · «Reviewing the seeded PR #482 always returns 0 findings» — у сідовому PR `patch = NULL`; it-тест перевіряє `finding_lines` із сідового рев'ю, а не з нового запуску. · «server typecheck does not cover test/ and scripts/» — запускати тести.
- Acceptance:
  - [ ] `pnpm exec vitest run test/smart-diff-helpers.test.ts test/smart-diff-service.test.ts` — зелені.
  - [ ] `pnpm exec vitest run test/smart-diff.it.test.ts` — зелений (Docker доступний).
  - [ ] `pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known` — 0 нових порушень; `.dependency-cruiser-known-violations.json` не змінено.
  - [ ] `pnpm lint` — зелений.
  - [ ] `grep -rnE "llm|completeStructured" server/src/modules/smart-diff/` — порожньо.
- Нові тести: так — helpers (unit), service (unit, фейковий repo), route (integration)
- Перевірка: `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts' && pnpm typecheck && pnpm exec vitest run .it.test && pnpm lint && pnpm exec depcruise src ../reviewer-core/src --config .dependency-cruiser.cjs --ignore-known`

### T6 · ui · Findings у `FileCard` / `CodeLine` (смуга, мітка, коментар, блок поза диффом)
- Depends-on: T2
- Owned paths: `client/src/components/diff-viewer/findings.ts` (create) · `client/src/components/diff-viewer/findings.test.ts` (create) · `client/src/components/diff-viewer/FindingComment/FindingComment.tsx` (create) · `client/src/components/diff-viewer/FindingComment/index.ts` (create) · `client/src/components/diff-viewer/OutsideDiffFindings/OutsideDiffFindings.tsx` (create) · `client/src/components/diff-viewer/OutsideDiffFindings/index.ts` (create) · `client/src/components/diff-viewer/FileCard/FileCard.tsx` (modify) · `client/src/components/diff-viewer/FileCard/FileCard.test.tsx` (create) · `client/src/components/diff-viewer/CodeLine/CodeLine.tsx` (modify) · `client/src/components/diff-viewer/styles.ts` (modify) · `client/src/components/diff-viewer/index.ts` (modify) · `client/src/lib/findings.ts` (modify) · `client/src/lib/findings.test.ts` (modify)
- Що зробити:
  - `lib/findings.ts`: `latestReviewFindings(reviews: ReviewRecord[]): FindingRecord[]` — те саме правило, що в T4 (найновіше рев'ю кожного `agent_id`, вхід newest-first як від `/pulls/:id/reviews`). Тест у `findings.test.ts` з тим самим кейсом (агент A ×2, агент B, null).
  - `diff-viewer/findings.ts` (чисті хелпери + контракт пропсів, за зразком `comments.ts:9-22`): `interface DiffFindingApi { findings: FindingRecord[]; show: boolean; pendingId: string | null; onAction(f: FindingRecord, action: FindingActionKind): void }`; `findingKey(f) = lineKey("RIGHT", f.start_line)`; `partitionFindings(fileFindings, renderedKeys) → { matched: Map<string, FindingRecord[]>; outside: FindingRecord[] }` (дзеркало `partitionThreads`, `comments.ts:89`); `topSeverity(list)` через `SEVERITY_ORDER` з `@/lib/findings` (колір смуги, коли на рядку кілька findings). Типи shared — лише `import type`.
  - `FindingComment` — спрощена копія `app/.../_components/FindingCard/FindingCard.tsx:54-115`: `SeverityBadge` (некомпактний), title, `Markdown` rationale, блок «Suggested fix» (`prReview.finding.suggestedFix`), Accept/Dismiss (`Button`, `active`, `disabled={pending}`), теги accepted/dismissed (`prReview.finding.*`); P3 — згортається кліком по заголовку (кнопка з `aria-expanded`, підписи `smartDiff.collapseFinding/expandFinding`), за замовчуванням розгорнутий. Відступ як у `cs.thread` (`comments.ts:133`). Кольори — лише `SEV[severity]` з `@devdigest/ui`.
  - `OutsideDiffFindings` (P2) — як `OutdatedComments`: заголовок `smartDiff.outsideDiffTitle`, список `FindingComment`.
  - `CodeLine`: нові пропси `findings: FindingRecord[]` і `findingApi?: DiffFindingApi`. Якщо `findings.length > 0`: ліва смуга 3px кольору `SEV[topSeverity].c` (`borderLeft` лонгхендом) і мітка справа `t("smartDiff.lineLabel.<SEV>")` у кольорах `SEV[..].c / .bg`; під рядком `FindingComment` для кожного finding, лише коли `findingApi.show`. Стилі — хелпери у `styles.ts` (`findingStripeFor`, `findingLabelFor`).
  - `FileCard`: нові пропси `findings?: DiffFindingApi` і `hasFindings?: boolean`. Фільтр findings за `f.file === file.path`, `partitionFindings` з тим самим `renderedKeys`, що й для тредів (`FileCard.tsx:45-48` — один набір ключів на обидва). У заголовку — крапка (8px, `var(--crit)`, `role="img"`, `aria-label`/`title` = `smartDiff.fileHasFindings`) коли `hasFindings`, розміщена ПЕРЕД лічильником GitHub-коментарів (`FileCard.tsx:67`), без числа. Наприкінці тіла — `OutsideDiffFindings`, коли `show && outside.length > 0`.
  - `index.ts`: додати `export type { DiffFindingApi } from "./findings";`.
  - `FileCard.test.tsx` (RTL, `NextIntlClientProvider` з `prReview` + `shell`, як `FindingCard.test.tsx:29-35`): (1) патч з доданим рядком 11 + CRITICAL finding на 11 → видно `blocker`, title, rationale; клік Accept викликає `onAction(f, "accept")`; (2) `hasFindings` → `getByRole("img", { name: /has review findings/i })`, без нього — відсутній; (3) finding на рядку 999 → у блоці «Findings outside the diff»; (4) `show: false` → title не видно, мітка `blocker` лишається.
- Skills to use: `react-best-practices` · `frontend-ui-architecture` · `react-testing-library` · `next-best-practices` (next-intl) · `security` (rationale/suggestion — недовірений вивід LLM, рендер лише через існуючий `Markdown`, без `dangerouslySetInnerHTML`) · `typescript-expert`
- INSIGHTS: `client/INSIGHTS.md` · «Finding rules live in lib/findings.ts; components/ never imports app/» — не імпортувати `FindingCard` з `app/`, правила findings — у `lib/findings.ts`. · «Runtime imports from @devdigest/shared break the Next build» — лише `import type`. · «"Updating a style property during rerender (borderColor)…"» — смугу задавати лонгхендами `borderLeftWidth/Style/Color`. · «Mutation errors are already toasted globally» — не тостити помилку Accept/Dismiss.
- Acceptance:
  - [ ] `pnpm exec vitest run src/components/diff-viewer src/lib/findings.test.ts` — зелені всі 4 сценарії `FileCard.test.tsx`, `findings.test.ts` (partition, topSeverity) і `latestReviewFindings`.
  - [ ] `pnpm lint` — без порушень заборони `components/ → app/`.
  - [ ] `grep -rn "#[0-9a-fA-F]\{3,6\}" client/src/components/diff-viewer/FindingComment client/src/components/diff-viewer/OutsideDiffFindings` — порожньо (тільки токени `SEV`/CSS-змінні).
- Нові тести: так — `FileCard.test.tsx`, `diff-viewer/findings.test.ts`, кейс у `lib/findings.test.ts`
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint`

### T5 · ui · Групи за ролями в `DiffViewer` (заголовки, лічильники, згортання)
- Depends-on: T6
- Owned paths: `client/src/components/diff-viewer/constants.ts` (modify) · `client/src/components/diff-viewer/grouping.ts` (create) · `client/src/components/diff-viewer/grouping.test.ts` (create) · `client/src/components/diff-viewer/GroupSection/GroupSection.tsx` (create) · `client/src/components/diff-viewer/GroupSection/styles.ts` (create) · `client/src/components/diff-viewer/GroupSection/index.ts` (create) · `client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx` (modify) · `client/src/components/diff-viewer/DiffViewer/DiffViewer.test.tsx` (create) · `client/src/components/diff-viewer/index.ts` (modify)
- Що зробити:
  - `constants.ts`: `ROLE_ORDER` (`core, tests, wiring, docs, boilerplate`, закріплений через `satisfies Record<SmartDiffRole, true>` як `lib/findings.ts:9`), `COLLAPSED_ROLES = ["docs", "boilerplate"]`, `ROLE_LABEL_KEY: Record<SmartDiffRole, string>` → `smartDiff.coreLabel/testsLabel/wiringLabel/docsLabel/boilerplateLabel`; `type DiffOrder = "smart" | "original"`. `AUTO_EXPAND_MAX_LINES` не змінювати.
  - `grouping.ts` (чисті): `groupFiles(smartDiff: SmartDiff, files: PrFile[]): { role; files: PrFile[]; filesWithFindings: number }[]` — порядок `ROLE_ORDER`, PrFile за `path`, порожні групи відкинуті, файли з `pr.files`, яких немає у smart-diff, — у `core` (нічого не губиться); `filesWithFindings` = кількість файлів групи з `finding_lines.length > 0`. `findingPaths(smartDiff): Set<string>`.
  - `GroupSection`: заголовок-кнопка (`aria-expanded`, `aria-label` = `smartDiff.expandGroup/collapseGroup`) — шеврон, мітка ролі, далі (якщо `filesWithFindings > 0`) червона крапка `var(--crit)` + число з `title`/`aria-label` = `smartDiff.filesWithFindings`, і ПІСЛЯ неї `smartDiff.filesCount`. `defaultCollapsed` = роль у `COLLAPSED_ROLES`; файли рендеряться через `FileCard` (їхнє власне правило `AUTO_EXPAND_MAX_LINES` не чіпаємо). P3: `position: sticky; top: 0` у `GroupSection/styles.ts`.
  - `DiffViewer`: нові пропси `findings?: DiffFindingApi`, `smartDiff?: SmartDiff | null`, `order?: DiffOrder` (default `"original"`, щоб існуючі виклики не змінили поведінку). `order === "smart" && smartDiff` → `GroupSection` для кожної групи; інакше — плаский список у порядку `files` (як зараз). В обох режимах `FileCard` отримує `findings` і `hasFindings = findingPaths(smartDiff).has(path)`.
  - `index.ts`: експорт `type DiffOrder`.
  - Тести: `grouping.test.ts` — порядок, відкидання порожніх, «загублений» файл → core, `filesWithFindings` рахує файли, не findings (файл з 3 finding_lines = 1). `DiffViewer.test.tsx` — (1) smart: заголовки «Core», «Tests», «Wiring», «Docs», «Boilerplate» у цьому порядку (`getAllByRole("button", { name: /expand|collapse/i })`), «2 files» тощо; `pnpm-lock.yaml` всередині Boilerplate; файли docs/boilerplate не видно до кліку по заголовку, файли core видно; червона крапка групи з числом 1 при двох finding_lines в одному файлі; (2) original: плаский список у порядку `files`, без заголовків груп.
- Skills to use: `react-best-practices` · `frontend-ui-architecture` · `react-testing-library` · `next-best-practices` · `typescript-expert`
- INSIGHTS: `client/INSIGHTS.md` · «Runtime imports from @devdigest/shared break the Next build» — `SmartDiffRole` лише як тип, рантайм-список ролей локальний із `satisfies`. · «Finding rules live in lib/findings.ts; components/ never imports app/» — `GroupSection` нічого не імпортує з `app/`.
- Acceptance:
  - [ ] `pnpm exec vitest run src/components/diff-viewer` — зелені `grouping.test.ts` і обидва сценарії `DiffViewer.test.tsx`, а також тести T6.
  - [ ] Існуючий виклик `<DiffViewer files commenting />` без нових пропсів рендерить плаский список (тест-сценарій 2).
  - [ ] `pnpm lint` — зелений.
- Нові тести: так — `grouping.test.ts`, `DiffViewer.test.tsx`
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint`

### T7 · ui · `DiffTab`: хук smart-diff, перемикач порядку, findings, інвалідація
- Depends-on: T4, T5
- Owned paths: `client/src/lib/hooks/smart-diff.ts` (create) · `client/src/lib/hooks/keys.ts` (modify) · `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx` (modify) · `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx` (create) · `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (modify)
- Що зробити:
  - `keys.ts`: `smartDiff: (prId: Id) => ["smart-diff", prId] as const`.
  - `hooks/smart-diff.ts` за зразком `hooks/intent.ts:10-16`: `usePrSmartDiff(prId)` → `api.get<SmartDiffResponse>(\`/pulls/${prId}/smart-diff\`)`, `enabled: !!prId`.
  - `DiffTab`: `usePrSmartDiff(prId)`, `usePrReviews(prId)`, `useFindingAction()`; `latestFindings = latestReviewFindings(reviews ?? [])`. Стан `order` (default `"smart"`) і перемикач із двох `Button kind="ghost" size="sm" active` з `aria-pressed` у `role="group"` (`aria-label` = `smartDiff.orderLabel`), підписи `smartDiff.smartOrder/originalOrder`. Видимість коментарів: `const [override, setOverride] = useState<boolean | null>(null); const show = override ?? latestFindings.length > 0;` — передається і в `commenting.showComments`, і в `DiffFindingApi.show`; кнопка «Show/Hide comments ({count})» (`smartDiff.showComments/hideComments`, count = GitHub-коментарі + findings) показується, коли count > 0; після публікації коментаря — `setOverride(true)` (як зараз `DiffTab.tsx:34`). `DiffFindingApi.onAction` → `useFindingAction().mutate({ findingId, action, prId })`, `pendingId` — id finding, для якого мутація в процесі. P3: якщо `reviews` завантажено і їх 0 — рядок `smartDiff.reviewNotRun` замість індикаторів. Передати в `DiffViewer`: `files`, `commenting`, `findings`, `smartDiff: data ?? null`, `order`.
  - `page.tsx` (P3): в `onRunDone` (рядок 161) додати `qc.invalidateQueries({ queryKey: queryKeys.smartDiff(prId) })` поряд з `refetchReviews()`, щоб лічильники оновились без перезавантаження.
  - `DiffTab.test.tsx` (RTL; `vi.mock("@/lib/hooks/reviews")` і `vi.mock("@/lib/hooks/smart-diff")` — шлях як імпортує компонент): (1) за замовчуванням Smart order — видно заголовки груп; клік «Original order» → заголовків груп немає, файли в порядку `files`; (2) є findings → finding-коментар видно одразу; клік «Hide comments» → title зникає; клік Dismiss → `mutate` викликано з `{ findingId, action: "dismiss", prId }`; (3) `reviews = []` → видно «Review not run yet».
- Skills to use: `next-best-practices` · `react-best-practices` · `frontend-ui-architecture` · `react-testing-library` · `typescript-expert` · `security`
- INSIGHTS: `client/INSIGHTS.md` · «React Query keys only through queryKeys; no hooks barrel» — ключ лише через `queryKeys.smartDiff`, хук імпортувати з `@/lib/hooks/smart-diff`, `vi.mock` на той самий шлях. · «Mutation errors are already toasted globally» — без власного тосту на помилку Accept/Dismiss. · «Runtime imports from @devdigest/shared break the Next build» — `SmartDiffResponse` лише як тип.
- Acceptance:
  - [ ] `pnpm exec vitest run "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab"` — зелені 3 сценарії.
  - [ ] `pnpm test && pnpm typecheck && pnpm lint` — зелені.
  - [ ] Ручне демо P1 (сервер з T4, PR з реальними патчами з GitHub, не сідовий #482): групи в порядку core → tests → wiring → docs → boilerplate з мітками і «N files»; lock-файл у Boilerplate; Docs і Boilerplate згорнуті при відкритті; після Run review (вкладка Findings → назад у Files changed) заголовок групи показує кількість файлів із findings, на картці файлу — крапка; у розгорнутому файлі під потрібним рядком — коментар із severity/title/rationale і міткою `blocker|warning|suggestion`; «Original order» повертає порядок GitHub.
  - [ ] `cd e2e && npm run …` для флоу `05-pr-diff` (див. `e2e/README.md`) — `src/config.ts` усе ще видно (core, розгорнута група).
- Нові тести: так — `DiffTab.test.tsx`
- Перевірка: `cd client && pnpm test && pnpm typecheck && pnpm lint`

## 4. Контракти й схема БД
- Контракт: лише розширення `SmartDiffRole` до `['core','tests','wiring','docs','boilerplate']` — серверна копія T1, клієнтська T2, ідентично; решта `vendor/shared` не змінюється. `SmartDiff` / `SmartDiffResponse` використовуються як є.
- Схема БД: — (нових таблиць і міграцій немає; читання через існуючі `getPull`, `getPrFiles`, `reviewsForPull`).

## 5. Поза межами
- `pseudocode_summary`, справжній `split_suggestion` (too_big / proposed_splits) і банер «PR is large» (рядки `largeTitle/largeBody` уже є, але не використовуються).
- Використання `classifyFile` як prompt-prefilter у review-run (наступний milestone).
- Перенесення `FindingCard` у `components/` і рефакторинг FindingsTab.
- Переклад наявних захардкоджених англійських рядків у `DiffTab` поза новими ключами.
- Документація (`server/README.md` route map, client docs) — агент `doc-writer` після реалізації.

## 6. Ризики й відкриті питання
- **Сідовий PR #482 має `patch = NULL`** (server INSIGHTS) — у ньому всі findings підуть у блок «outside the diff», а групування дасть лише Core. Для демо P1 потрібен PR, синхронізований з GitHub, з файлами всіх ролей; інакше «п'ять груп» у демо не буде (UI ховає порожні групи — рішення §2 п.4).
- Порядок «як у GitHub» спирається на `getPrFiles` / `PullsRepository` без `ORDER BY` (порядок вставки в heap, не гарантований Postgres). Наявна поведінка, не змінюємо; якщо порядок «стрибає» — окрема задача (колонка `position`, міграція).
- Два джерела індикаторів: `finding_lines` (smart-diff) і коментарі (reviews). Правило «останнього рев'ю» дубльоване на сервері й клієнті й закріплене однаковим тест-кейсом; поки один із запитів перезавантажується, можлива коротка розбіжність.
- `staleTime` 30с глобально: якщо run завершився, коли вкладка Findings не змонтована (`onRunDone` не викличеться), лічильники оновляться при наступному маунті після 30с або при перезавантаженні.
- Спірна класифікація поза завданням (не змінювали, лише фіксуємо тестом): `package.json` → core, `src/config.ts` → core, `dist/**`/`build/**` — на будь-якій глибині (`client/dist/x.js` → boilerplate; вирішено користувачем). Якщо потрібна інша поведінка — скажіть до T3.
- Флоу e2e `05-pr-diff` залежить від того, що `src/config.ts` видно у Files changed: він у Core (розгорнута група) — очікуємо, що флоу лишиться зеленим; перевіряється в T7.

## 7. Нотатки для рев'юерів
- Архітектура: `classify.ts`/`constants.ts`/`helpers.ts` мають лишатися чистими (без Fastify/Drizzle/container); `service.ts` — з вузькими deps без імпорту `reviews/repository.ts` (правило `no-cross-module-internals`); роут — `getContext` + один виклик. На клієнті — `components/diff-viewer` не імпортує з `app/` (FindingComment — копія, а не імпорт FindingCard); правило «останнього рев'ю» живе в `lib/findings.ts`, а не в JSX.
- Безпека: `rationale`/`suggestion` і шляхи файлів — недовірений вивід LLM/PR, рендер лише через React-екранування та існуючий `Markdown`; regex у класифікаторі будується лише з власних константних патернів (без ReDoS із вводу); роут workspace-scoped через `getPull(workspaceId, prId)` → 404 для чужого PR (перевіряється в it-тесті).

### T8 · ui · Фікси після plan-verifier / architecture-reviewer
- Depends-on: T5, T6, T7
- Owned paths: `client/src/components/diff-viewer/grouping.ts` · `client/src/components/diff-viewer/grouping.test.ts` · `client/src/components/diff-viewer/FindingComment/FindingComment.tsx` · `client/src/components/diff-viewer/FindingComment/FindingComment.test.tsx` (create) · `client/src/components/diff-viewer/styles.ts` · `client/src/test/smoke.test.tsx`
- Що зробити:
  1. `grouping.ts:35` — прибрати сортування за `path`; файли в групі йдуть у вхідному порядку `files` (= `getPrFiles`, §2 п.4). Оновити `grouping.test.ts` («sorts files by path» → «keeps input order within a group»).
  2. `FindingComment.tsx` — `SeverityBadge` некомпактний (без `compact`), як у T6.
  3. `styles.ts` `findingBorderFor` — не змішувати shorthand `border` з лонгхендами `borderLeft*`: задати всі сторони лонгхендами (client INSIGHTS «Updating a style property during rerender (borderColor)…»).
  4. `smoke.test.tsx` — додати namespace `prReview` у messages провайдера, щоб не було `MISSING_MESSAGE: prReview` у stderr тесту «diff viewer parses a unified patch».
  5. `FindingComment.test.tsx` — тест P3: клік по заголовку згортає тіло (rationale зникає, `aria-expanded="false"`), повторний клік розгортає.
- Acceptance:
  - [ ] `pnpm exec vitest run src/components/diff-viewer src/test/smoke.test.tsx` — зелені; у виводі немає `MISSING_MESSAGE`.
  - [ ] `pnpm typecheck && pnpm lint` — зелені.
- Перевірка: `cd client && pnpm exec vitest run src/components/diff-viewer src/test/smoke.test.tsx && pnpm typecheck && pnpm lint`
