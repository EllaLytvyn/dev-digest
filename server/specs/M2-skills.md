# M2 · Скіли для рев'ю-агентів — server

> Пара до UI-специфікації: [`client/specs/M2-skills.md`](../../client/specs/M2-skills.md).
> **Скіл** — текстовий блок конфігурації: назва, директивний опис, тип і тіло в markdown.
> Скіли зберігаються в БД, перевикористовуються кількома агентами й потрапляють у промпт агента
> окремим блоком у заданому порядку. **Скіл нічого не виконує.** Це лише текст.
> Сервер зберігає історію версій тіла скіла (Versions), записує, які скіли були в промпті
> кожного прогону, і рахує з цього статистику (Stats).
> Рішення — 2026-12-03, переглянуто після оновлення дизайнів (див. §2).

## 1. Поточний стан

| Шар | Що вже є | Чого бракує |
|---|---|---|
| БД `db/schema/skills.ts` | `skills` (`name`, `description`, `type`, `source`, `body`, `enabled`, `version`, `evidence_files`), `skill_versions` (`skill_id`, `version`, `body`, `created_at`) | `skill_versions.message` (підпис версії) |
| БД `db/schema/agents.ts` | `agent_skills` (`agent_id`, `skill_id`, `order`), cascade з обох боків | — (D1: окремий `enabled` на зв'язку не потрібен) |
| БД прогонів | `agent_runs` (`ran_at`, `status`, `agent_id`), `reviews.run_id`, `findings` (`category`, `accepted_at`, `dismissed_at`) | **немає запису, які скіли були в промпті прогону**, тому статистику скіла рахувати нема з чого |
| Контракти `contracts/knowledge.ts` | `Skill`, `SkillType`, `SkillSource`, `AgentSkillLink` | лічильники, статистика, версії, імпорт, `source` для завантаженого файлу |
| `modules/agents` | `linkedSkills`, `setSkills`, `linkSkill`, `GET/POST /agents/:id/skills` | **немає перевірки, що `skill_id` належать воркспейсу**; `Agent` DTO без кількості скілів |
| `modules/skills` | — | модуля немає |
| `reviews/run-executor.ts` | ✅ **виправлено** в коміті `b6ad10d` (гілка `feat/m2-skills`): передає прив'язані + увімкнені скіли в порядку `order` (`selectPromptSkills`, `renderSkill` у `reviews/helpers.ts`), лог `Skills: N attached — … (~T tokens)` | запис у `agent_run_skills` (§4); `skills_tokens` у трасі |
| `reviewer-core` | рендерить `## Skills / rules`, `prompt_assembly.skills` у трасі | змін **не потрібно** |
| `.claude/skills/pr-self-review` | існує, `disable-model-invocation: true` | — |

## 2. Рішення

| # | Рішення |
|---|---|
| D1 | **Чекбокс у вкладці Skills агента означає прив'язку** (рядок в `agent_skills`). Порядок задається тільки серед прив'язаних. |
| D2 | **Глобальний `skills.enabled`** (перемикач на картці та в Config). **У промпт потрапляє скіл, який прив'язаний до агента І має `enabled = true`.** |
| D3 | **Імпортований скіл зберігається вимкненим** (`source = 'imported_file'`). Людина читає тіло й вмикає скіл явно. Скіл, створений вручну, одразу увімкнений. Політику примушує сервер. |
| D4 | **Імпорт приймає `.md` / `.markdown` і `.zip`**, розбір на сервері в пам'яті через `fflate`. Ядро — `SKILL.md` з найменшою глибиною вкладення, а якщо його немає — єдиний `.md`. Решта файлів лише перелічується; вони не читаються й не виконуються. |
| D5 | **Лічильники й статистику не зберігаємо, а рахуємо** запитами під час читання. |
| D6 | **Правки `@devdigest/shared` лише додають нове** і вносяться однаково в обидві копії. ⚠ У PR-описі позначити окремо (CLAUDE.md: зміни vendor/shared погоджуються). |
| D7 | **Один агент Test Quality Reviewer і 3–4 скіли** (§10). Агент і скіли є в початкових даних (`db/seed.ts`, `db/seed-skills.ts`), як у шаблоні курсу; `edge-cases` засіяно вимкненим (`imported_file`, D3). Каталог має ще шість скілів курсу, не прив'язаних до агентів. Повторний seed нічого не перезаписує. Створення й імпорт через UI проходять у лабі (§10). |
| D8 | **Версії.** Кожне збереження зі зміною змісту (`name` / `description` / `type` / `body`) або з непорожнім підписом робить `version + 1` і записує знімок **тіла** з необов'язковим підписом (`message`) у `skill_versions`. Перемикання `enabled` версію не змінює. **Restore vN** нічого не переписує: він створює нову версію з тілом vN і підписом `Restored from vN`. |
| D9 | **Скіли прогону записуються** (нова таблиця `agent_run_skills`, §4): для кожного прив'язаного на момент прогону скіла — його версія, позиція і чи був він у промпті. З цього рахується Stats (§6), а заодно прогін стає відтворюваним: відомо, яка саме версія тексту була в промпті. |
| D10 | **Статистика — це кореляція, а не причинність.** «Знахідки скіла» — це знахідки прогонів, у промпті яких цей скіл був. Ні модель, ні грунтування не приписують знахідку конкретному скілу. В UI це пишемо прямо. Донат «Findings by category» показує **кількість знахідок**: `$` на макеті — помилка. |
| D11 | **Evals:** вкладка й кнопка «Run on evals» є в UI, але вимкнені до L06. Серверної частини в M2 немає. |
| D12 | **Поза скоупом:** імпорт за URL, community-каталог, окремий `enabled` на зв'язку, CI-ранер (`.devdigest/skills/<slug>.md`), eval-набори скілів, версіонування name/description/type (у знімку лише тіло). |

## 3. Зміни контрактів (`@devdigest/shared`, обидві копії)

`contracts/knowledge.ts`
```ts
export const SkillSource = z.enum(['manual', 'imported_url', 'imported_file', 'extracted', 'community']);

export const Skill = z.object({
  // …existing fields…
  /** Computed on read, never stored. */
  agent_count: z.number().int().optional(),         // agents linking it now
  pull_rate: z.number().min(0).max(1).nullish(),    // §6; null = no runs in window
  accept_rate: z.number().min(0).max(1).nullish(),  // §6; null = no decided findings
  body_tokens: z.number().int().optional(),         // server tokenizer, saved body
});

export const SkillInput = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(1000),  // directive, required
  type: SkillType,
  body: z.string().trim().min(1).max(50_000),
});

/** PUT /skills/:id */
export const SkillUpdate = SkillInput.partial().extend({
  enabled: z.boolean().optional(),
  version_message: z.string().trim().max(200).optional(),   // "What changed?"
});

export const SkillVersion = z.object({
  version: z.number().int(),
  body: z.string(),
  message: z.string().nullable(),
  created_at: z.string(),
});

export const SkillStats = z.object({
  window_days: z.number().int(),                    // 30
  agents: z.array(z.object({ id: z.string(), name: z.string() })),
  pull_rate: z.number().nullable(),
  accept_rate: z.number().nullable(),
  findings: z.number().int(),
  findings_by_category: z.record(FindingCategory, z.number().int()),
});

export const SkillImportRequest = z.object({ filename: z.string().min(1).max(255), content_base64: z.string().min(1) });
export const SkillImportPreview = z.object({
  name: z.string(), description: z.string(), type: SkillType, body: z.string(),
  core_file: z.string(), ignored_files: z.array(z.string()), warnings: z.array(z.string()),
});

export const Agent = z.object({
  // …existing fields…
  skill_count: z.number().int().optional(),
});
```

`contracts/trace.ts`
```ts
export const PromptAssembly = z.object({
  // …existing fields…
  skills_tokens: z.number().int().nullish(),   // nullish: old traces have no key
});
```

Нові поля `optional` / `nullish`: старі траси й наявні споживачі `Skill` / `Agent` (productionize, eval) не ламаються. `FindingCategory` імпортується з `contracts/findings.ts`.

## 4. Схема БД і міграція

Одна нова міграція (`pnpm db:generate` → `0013_*.sql`). Старі міграції не чіпаємо. Схему проектуємо за скілом `postgresql-table-design`.

```ts
// db/schema/skills.ts
source: text('source', { enum: ['manual', 'imported_url', 'imported_file', 'extracted', 'community'] }),
// skill_versions
message: text('message'),            // nullable; old rows → NULL → UI "—"

// db/schema/runs.ts (or skills.ts) — which skills a run had, and at which version
export const agentRunSkills = pgTable('agent_run_skills', {
  runId: uuid('run_id').notNull().references(() => agentRuns.id, { onDelete: 'cascade' }),
  skillId: uuid('skill_id').notNull().references(() => skills.id, { onDelete: 'cascade' }),
  skillVersion: integer('skill_version').notNull(),
  position: integer('position').notNull(),       // agent_skills.order at run time
  injected: boolean('injected').notNull(),       // false = linked but disabled
}, (t) => ({
  pk: primaryKey({ columns: [t.runId, t.skillId] }),
  skillIdx: index('agent_run_skills_skill_id_idx').on(t.skillId),   // stats lookups + cascade
}));
```

- Нова колонка `source` — це `text` без CHECK, тож для неї міграції не потрібно. У міграції `0013` мають бути **лише** `skill_versions.message` і `agent_run_skills`.
- `db/rows.ts`: `SkillRow`, `SkillVersionRow`.
- Старі прогони не мають рядків в `agent_run_skills`, тому статистика рахується лише з прогонів після M2. Бекфілу не робимо: які скіли були в старих промптах, невідомо (як із вартістю в M1).

## 5. API

Новий модуль `src/modules/skills/` (`routes.ts`, `service.ts`, `repository.ts`, `helpers.ts`, `constants.ts`) і один рядок у `modules/index.ts`. Усі запити обмежені воркспейсом.

| Метод і шлях | Тіло → відповідь | Примітки |
|---|---|---|
| `GET /skills` | → `Skill[]` з `agent_count`, `pull_rate`, `accept_rate` | агрегати — фіксована кількість запитів з `GROUP BY skill_id`, без N+1 |
| `GET /skills/:id` | → `Skill` + `body_tokens` | 404 поза воркспейсом |
| `POST /skills` | `SkillInput & { source?: 'manual' \| 'imported_file', version_message? }` → `201 Skill` | `enabled = source === 'manual'` (D3). Знімок v1 з підписом: manual → `Initial version`; import → `Imported from <filename>` |
| `PUT /skills/:id` | `SkillUpdate` → `Skill` | D8; `SELECT … FOR UPDATE` в одній транзакції (server/INSIGHTS «Read-then-write agent version bump lost concurrent edits»). Без `version_message` → `NULL` |
| `DELETE /skills/:id` | → `{ ok: true }` | версії, зв'язки й `agent_run_skills` видаляються каскадом |
| `GET /skills/:id/versions` | → `SkillVersion[]` (від новішої) | |
| `POST /skills/:id/restore` | `{ version }` → `Skill` | нова версія з тілом vN, підпис `Restored from vN`; 404, якщо такої версії немає |
| `GET /skills/:id/stats` | → `SkillStats` | §6 |
| `POST /skills/import/preview` | `SkillImportRequest` → `SkillImportPreview` | нічого не зберігає; `bodyLimit` ≈ 1.4 MB; помилки → 422 |
| `GET /agents`, `GET /agents/:id` | + `skill_count` | |
| `POST /agents/:id/skills` | без змін у формі | **нове:** `skill_id` поза воркспейсом → 422; дублікати → 422 |

Шари (скіл `onion-architecture`):
- `SkillsService({ repo, archive, tokenizer })` — вузькі залежності, а не `Container`.
- `container.skillsRepo`; адаптер `src/adapters/archive/` (`ArchiveReader`, `FflateArchiveReader`) + `ContainerOverrides.archive`; `fflate` додати до `SDKS` у `.dependency-cruiser.cjs`.
- Чистий парсинг — у `skills/helpers.ts`.
- Запис `agent_run_skills` — метод `ReviewRepository` (`run.repo.ts`), бо пише таблицю прогону. Executor уже має `linkedSkills`.

## 6. Статистика (Stats і картки)

Вікно — останні **30 днів** за `agent_runs.ran_at`, лише прогони зі `status = 'done'`.

| Метрика | Визначення | Порожньо |
|---|---|---|
| Used by | кількість агентів у `agent_skills` зараз + їхні `id`, `name` | `0`, порожній список |
| Pull frequency | `injected = true` / усі рядки `agent_run_skills` скіла у вікні. Тобто частка прогонів, де скіл був прив'язаний **і** справді потрапив у промпт | `null` → «—» |
| Accept rate | `accepted / (accepted + dismissed)` серед знахідок прогонів, де скіл був у промпті (`injected`) | `null` → «—» |
| Findings (30d) | кількість знахідок цих самих прогонів (`agent_run_skills ⋈ agent_runs ⋈ reviews.run_id ⋈ findings`) | `0` |
| Findings by category | та сама вибірка з `GROUP BY findings.category` (`bug · security · perf · style · test`), **кількості** | усі `0` |

- Знахідки рахуються після grounding: у `findings` відкинутих немає.
- Accepted / dismissed беремо з `findings.accepted_at` / `dismissed_at`. Якщо в рядку заповнено обидва, рахується той, що пізніший.
- Для `GET /skills` (картки) — лише `pull_rate` і `accept_rate`, тими самими запитами, згрупованими по `skill_id`.

## 7. Імпорт: алгоритм і безпека

```
filename + base64 ──► розширення? ─┬─ .md/.markdown ─► UTF-8 (fatal) ─► parse ─► preview
                                   ├─ .zip ─► магічні байти PK\x03\x04 ─► central directory
                                   │          ─► обрати ядро ─► inflate ЛИШЕ ядро ─► parse ─► preview
                                   └─ інше ─► 422 "Unsupported file type"
```

1. **Розмір:** після декодування base64 — ≤ 1 MB. Довжину рядка base64 перевіряємо ще до декодування.
2. **`.zip`:**
   - Ліміти, які перевіряємо за central directory, **до** розпакування: ≤ 500 записів; ядро ≤ 256 KB; сума ≤ 1 MB. `fflate` розпаковує в буфер саме заявленого розміру, тому заголовок, що бреше, не роздує пам'ять.
   - Дозволені методи стиснення — тільки stored і deflate.
   - Імена записів з `..`, абсолютним шляхом, `\` або NUL ядром не вважаються. На диск нічого не пишемо.
   - Службові записи (`__MACOSX/`, `._*`) ігноруються.
   - Вибір ядра: `SKILL.md` з найменшою глибиною (регістр не важливий). Якщо його немає — єдиний `.md`. Інакше — 422.
   - Решта файлів потрапляє в `ignored_files` **лише за іменем**.
3. **Текст:** `TextDecoder('utf-8', { fatal: true })`; NUL або невалідний UTF-8 → 422. BOM знімаємо.
4. **Frontmatter:** мінімальний власний парсер для `key: value` і блоків `|` / `>`. Беремо тільки `name`, `description`, `type`. Це не YAML-бібліотека, навмисно.
5. **Значення за замовчуванням і попередження:**

   | Поле | Звідки береться | Якщо немає |
   |---|---|---|
   | `name` | `name` з frontmatter | перший `# заголовок`, далі ім'я файлу |
   | `description` | `description` з frontmatter | порожній рядок і попередження; без опису зберегти не можна |
   | `type` | `type` з frontmatter | `custom` |
   | `body` | markdown після frontmatter | порожнє тіло → 422 |

6. **Збереження** — лише після підтвердження: `POST /skills` з `source: 'imported_file'`, тож скіл зберігається вимкненим.
7. **Довіра.** Тіло скіла йде в промпт **як інструкції**, без `<untrusted>`, інакше `INJECTION_GUARD` змусить модель його ігнорувати. Тому захист — людина: прев'ю, вимкнений стан після імпорту і свідоме увімкнення. Чужий скіл — це чужі інструкції в промпті агента.

## 8. Промпт, логи, траса

- ✅ Уже зроблено (`b6ad10d`): кожен скіл є окремим підблоком `### <name>` → опис → тіло, у порядку `order`, лише увімкнені. Лог виглядає як `Skills: N attached — a, b (~T tokens)`; вимкнені скіли не названо, вказано лише їхню кількість.
- **Додати:**
  - перед викликом моделі записати `agent_run_skills` для **кожного** прив'язаного скіла (`injected` = увімкнений, `skill_version` = `skills.version`);
  - `prompt_assembly.skills_tokens = tokenizer.count(assembly.skills)` (`cl100k_base`, тому в UI це «~»). Без скілів — `null`.
- Вкладка Preview в UI показує лише тіло й примітку, що агент отримує ще назву та опис (client §6).

## 9. Acceptance criteria (server)

- [ ] **AC-S1** `POST /skills` (manual) → увімкнений, `version = 1`, знімок із підписом `Initial version`.
- [ ] **AC-S2** `POST /skills` з `source: 'imported_file'` → `enabled = false` за будь-якого тіла запиту; підпис `Imported from <file>`.
- [ ] **AC-S3** `PUT` зі зміною тіла й `version_message` → `version + 1`, знімок із цим підписом. Лише `version_message` → `version + 1` з тим самим тілом. Лише `enabled` → версія та сама.
- [ ] **AC-S4** `POST /skills/:id/restore {version: 2}` → нова версія з тілом v2 і підписом `Restored from v2`; v2 не змінена.
- [ ] **AC-S5** `GET /skills` повертає правильні `agent_count`, `pull_rate`, `accept_rate`; скіл без прогонів має `null` і `null`. `GET /agents` повертає правильний `skill_count`.
- [ ] **AC-S6** `POST /agents/:id/skills` з чужим або вигаданим `skill_id`, або з дублікатом → 422, зв'язки не змінились.
- [ ] **AC-S7** Прогін записує `agent_run_skills` для всіх прив'язаних скілів; вимкнений має `injected = false`; `skill_version` збігається з `skills.version` на момент прогону.
- [ ] **AC-S8** `GET /skills/:id/stats` на фікстурі (2 прогони зі скілом, 1 без нього; 3 знахідки, 2 accepted, 1 dismissed) повертає очікувані `pull_rate`, `accept_rate`, `findings`, `findings_by_category`. Прогони старші за 30 днів і не-`done` не враховуються.
- [ ] **AC-S9** Прев'ю `.md` повертає поля і нічого не записує.
- [ ] **AC-S10** Прев'ю `.zip` із `SKILL.md`, `scripts/run.sh`, `helper.py`: ядро = `SKILL.md`, скрипти в `ignored_files`, їхній вміст не розпаковано.
- [ ] **AC-S11** Ліміти (> 500 записів, ядро > 256 KB, > 1 MB, не-zip `.zip`, `.exe`, бінарний `.md`) → 422 з причиною.
- [ ] **AC-S12** Прогін зі скілами: `skills_tokens > 0`; без скілів: `skills = null`, `skills_tokens = null`.
- [ ] **AC-S13** Видалення скіла прибирає його з агентів, версій і `agent_run_skills`.
- [ ] **AC-S14** `renderSkill` дає `### name` → опис (якщо є) → тіло; тест на сталому прикладі.
- [ ] **AC-S15** Міграція `0013` містить тільки `skill_versions.message` і `agent_run_skills`. `depcruise --ignore-known` зелений, baseline не зріс.

## 10. Лабораторна частина

### 10.1 Агент Test Quality Reviewer

Перевіряє **якість тестів** у PR: непокриті гілки, пропущені corner cases, надмірне мокування, флейки.
- Системний промпт — у `docs/agent-prompts/test-quality-reviewer.md`, модель — за `docs/agent-prompts/choosing-a-model.md`.
- Агента створює `pnpm db:seed` разом із прив'язаними скілами (D7).

### 10.2 Скіли (3 створюємо вручну + 1 імпортуємо)

| Скіл | Тип | Як заводимо | Директивний опис |
|---|---|---|---|
| `uncovered-branches` | rubric | Створити | Flag new or changed branches (if/else, switch cases, early returns, catch blocks) in the diff that no test in the PR exercises. |
| `over-mocking` | convention | Створити | Flag tests that mock the unit under test or its pure collaborators, so the assertion only checks the mock's own return value. |
| `flaky-tests` | rubric | Створити | Flag tests that depend on real time, randomness, network, test order or unawaited async work without control. |
| `edge-cases` | rubric | **Імпортувати** `docs/labs/m2-skills/edge-cases.md` | Flag tested functions whose tests cover only the happy path: no empty, null, boundary (0, 1, max), invalid or error input. |

Тіла пишемо директивно: правило → що флагувати → чого не флагувати → приклад. Після імпорту `edge-cases` треба ще й відредагувати (наприклад, уточнити межі), щоб у Versions з'явилася v2 з підписом.

### 10.3 Контрольний експеримент

1. **Фікстура.** PR з функцією, що має гілку й межовий випадок (`applyDiscount(price, pct)` з `if (pct > 100) throw …`), і тестом лише на happy-path.
   - PR #482 не підходить: `pr_files.patch = NULL` (server/INSIGHTS).
   - За замовчуванням — opt-in скрипт `server/scripts/fixture-test-quality-pr.ts`; альтернатива — справжній PR.
2. **Прогін A** — агент без скілів: гілку `pct > 100` і межі він пропускає.
3. **Прогін B** — скіли `uncovered-branches` + `edge-cases`: є знахідки на гілці й на межах (`0`, `100`, від'ємне значення).
4. **Траса B** → «Prompt assembly»: блок Skills із двома `### …` і `~N tokens`; `tokens_in` прогону B більший за A приблизно на `skills_tokens`.
5. Вимкнути `edge-cases` → прогін C: у трасі його немає, у лозі `Skills: 1 attached — uncovered-branches`.
6. Вкладка Stats `uncovered-branches`: Used by 1, pull 100%, findings > 0. Для `edge-cases` pull < 100% після прогону C.

## 11. План реалізації (server)

| # | Крок | Файли | Перевірка |
|---|---|---|---|
| S0 | ✅ Скіли в промпті | `reviews/run-executor.ts`, `reviews/helpers.ts` | `b6ad10d`, тести зелені |
| S1 | Контракти §3 в обох копіях | `{server,client}/src/vendor/shared/contracts/{knowledge,trace}.ts` | `tsc` у server, client, reviewer-core |
| S2 | Схема + міграція `0013` | `db/schema/{skills,runs}.ts`, `db/rows.ts`, `pnpm db:generate`, `pnpm db:migrate` | AC-S15 |
| S3 | Адаптер архіву + DI + depcruise | `adapters/archive/`, `platform/container.ts`, `.dependency-cruiser.cjs`, `package.json` (`fflate`, точна версія) | unit на `zipSync`-архівах |
| S4 | Helpers: DTO, правило бампу, імпорт-парсинг, вибір ядра | `modules/skills/{helpers,constants}.ts` | unit |
| S5 | Репозиторій: CRUD, версії, restore, агрегати й статистика | `modules/skills/repository.ts`, `container.skillsRepo` | `test/skills.it.test.ts` |
| S6 | Сервіс + маршрути + реєстрація | `modules/skills/{service,routes}.ts`, `modules/index.ts` | AC-S1…S5, S9…S11, S13 |
| S7 | Агенти: `skill_count`, перевірки `skill_id` | `modules/agents/*` | AC-S5, AC-S6 |
| S8 | Executor: `agent_run_skills`, `skills_tokens` | `reviews/run-executor.ts`, `reviews/repository/run.repo.ts` | AC-S7, AC-S8, AC-S12 |
| S9 | Лаб-матеріали | `docs/agent-prompts/test-quality-reviewer.md`, `docs/labs/m2-skills/`, `server/scripts/` | §10.3 вручну |
| S10 | Ворота | `pnpm lint`, unit, `.it.test`, depcruise, `/pr-self-review` вручну | — |

Залежності: S1 → S2 → S4/S5 → S6. S3 паралельно з S4. S7 і S8 — після S2.

## 12. Ризики і відкриті питання

- **Стара відкрита проблема відтворюваності частково закрита.** `agent_run_skills.skill_version` + `skill_versions` дають точний текст скіла для будь-якого прогону після M2. Лишилося: зміна набору скілів не бампить `agents.version`. Чи бампити — вирішимо на L06.
- **Знімок версії містить лише тіло.** Restore не повертає старі name / description / type. Дизайн каже «snapshots the body», тому так і залишаємо.
- **`fflate` — нова залежність.** Чистий JS; версію закріпити точно.
- **Розсинхрон копій `vendor/shared`.** Правимо однаково й перевіряємо `diff -rq`.
- **Токени — наближення** (`cl100k_base`). Для UI цього достатньо.
- **Статистика росте з `agent_run_skills`.** Для дев-масштабу індексу `skill_id` достатньо. На L08 переглянути, якщо прогонів стане багато.
