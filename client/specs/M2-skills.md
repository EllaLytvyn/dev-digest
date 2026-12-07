# M2 · Скіли для рев'ю-агентів — client

> Пара до серверної специфікації: [`server/specs/M2-skills.md`](../../server/specs/M2-skills.md). Рішення D1–D12, контракти й визначення метрик описані там.
> Мета UI:
> - сторінка **Skills** у вигляді master-detail: список карток ліворуч, редактор скіла праворуч з вкладками Config · Preview · Evals · Stats · Versions;
> - імпорт;
> - вкладка **Skills** у редакторі агента;
> - лічильники на картках агентів;
> - токени блоку скілів у трасі.
>
> Сторінки Agents і редактор агента вже існують, їх не перебудовуємо.
> Дизайн-джерела: 5 макетів «Skill Editor» (Config 1/6, Preview, Stats, Versions 5/6) і «Agents › Skills».

## 1. Поточний стан

| Місце | Що є | Чого бракує |
|---|---|---|
| `app/agents/[id]/page.tsx` | master-detail (список 280 px + редактор), вкладка в `?tab=`, `VALID_TABS = ["config"]` | `skills`. Це зразок для сторінки скілів |
| `AgentEditor.tsx` | рендерить `ConfigTab` незалежно від `tab` | перемикання вмісту за вкладкою |
| `AgentCard` | проп `skillCount` | **ніхто не передає `skillCount`** |
| `vendor/ui/nav.ts` | WORKSPACE: Pull Requests, Agents | група SKILLS LAB; `activeKeyFor` уже знає `/skills` |
| `messages/en/skills.json` | ключі під URL/community-імпорт (поза скоупом) | переписати |
| `RunTraceDrawer` → `PromptBlock` | блок Skills | токенів немає |
| `vendor/ui` | `Tabs`, `Modal`, `Dropdown`, `FormField`, `TextInput`, `SelectInput`, `Textarea`, `Checkbox`, `Toggle`, `Badge`, `Markdown` (безпечний), `CircularScore`, `charts`, `EmptyState`, `ErrorState`, `Skeleton` | редактора з номерами рядків немає, як і diff-переглядача |

## 2. Навігація і маршрути

- `vendor/ui/nav.ts`: група **SKILLS LAB** з пунктами `Skills` (`/skills`, `Sparkles`, `g s`) і `Agents` (перенесено з WORKSPACE). Conventions і Eval Dashboard з дизайну не додаємо, доки їх не збудовано.
- Маршрути, як у агентів:

  | Шлях | Що показує |
  |---|---|
  | `/skills` | список + праворуч «Select a skill» (ключ `page.selectPrompt` уже є в `skills.json`) |
  | `/skills/new` | список + порожній Config для створення |
  | `/skills/[id]?tab=config\|preview\|evals\|stats\|versions` | список + редактор; невідомий `tab` → `config` |

- Breadcrumb: `Skills Lab › Skills`.

## 3. Ліва колонка — список

Макет:
```
Skills                       [+ Add Skill ▾]     ├ ✎ Create skill
[🔍 Search skills…]                              └ ⇪ Import from file (.md / .zip)
┌───────────────────────────────────────┐
│ ✦ pr-quality-rubric             (●)   │
│ Rubric for evaluating overall PR …    │
│ [rubric]  ✎ Manual                    │
│ ───────────────────────────────────── │
│ 3 agents   71% pull   74% accept      │
└───────────────────────────────────────┘
│ ✦ phantom-api-gate              ( )   │   ← imported, вимкнений (приглушена картка)
│ [security]  ⇪ Imported                │
```

| # | Правило |
|---|---|
| L1 | `SkillCard`: іконка в кольорі типу, назва (mono), перемикач `enabled`, опис в один рядок з обрізанням, бейдж типу, мітка джерела, а під лінією — `N agents · X% pull · Y% accept`. |
| L2 | Кольори типів: rubric — `--accent`, convention — `--ok`, security — `--crit`, custom — `--text-muted`. Мапа в `lib/skills.ts` з `satisfies Record<SkillType, …>`, тип — лише через `import type` (client INSIGHTS «Runtime imports from @devdigest/shared break the Next build»). |
| L3 | Мітка джерела: `manual` → ✎ Manual, `extracted` → Extracted, `community` → 🌐 Community, `imported_file` / `imported_url` → ⇪ Imported. |
| L4 | Accept rate забарвлюється за порогами `≥ 70%` — `--ok`, `50–69%` — `--warn`, `< 50%` — `--crit`, як `78% accept` в `AgentCard` дизайну. `null` → `— pull` / `— accept` без кольору (D10). |
| L5 | Вимкнений скіл має приглушену картку (як вимкнений агент). Перемикач → `PUT { enabled }`, `stopPropagation`. |
| L6 | Активна картка підсвічена; клік → `/skills/[id]?tab=<поточна вкладка>`. Пошук фільтрує за назвою й описом на клієнті. |
| L7 | Порожній список: `EmptyState` «No skills yet» з діями «Create skill» / «Import from file». Завантаження — `Skeleton`, помилка — `ErrorState` з retry. |

## 4. Шапка редактора

```
✦ pr-quality-rubric  [rubric]  [⎇ v5]                              [▷ Run on evals]
Config   Preview   Evals   Stats   Versions
```
- Іконка, назва, бейдж типу, чип версії `v{version}` (іконка GitCommit).
- **Run on evals** — `disabled`, з tooltip «Available with evals (L06)» (D11).
- `Tabs` зі станом у `?tab=`. Вкладка **Evals** вимкнена з тим самим tooltip. На `/skills/new` активна лише Config.

## 5. Вкладка Config

```
Configuration [⎇ v5]                                              Enabled (●)
Name *         [pr-quality-rubric                                        ]
Description *  [Rubric for evaluating overall PR quality across …        ]
               Write it as a directive — this is the skill's interface.
Type           [rubric                                                 ⇕ ]
Skill body *
┌ 📄 pr-quality-rubric.md  [unsaved]                          166 tokens ┐
│  1 # PR Quality Rubric                                                  │
│  2                                                                      │
│  3 Evaluate the pull request against the following dimensions. …       │
└─────────────────────────────────────────────────────────────────────────┘
Version message (optional)
[Tightened scope rule; cap at 5 high-signal findings]
What changed in this version?
[Save] [Discard]
```

| # | Правило |
|---|---|
| C1 | **Enabled** (праворуч у заголовку) застосовується одразу (`PUT { enabled }`) і версію не змінює. Це той самий стан, що й перемикач на картці. |
| C2 | Name, Description, Type, Body — чернетка форми. **Save** → `PUT` лише зі зміненими полями + `version_message` з поля «Version message (optional)» (видно завжди; сам підпис без інших змін теж можна зберегти — буде нова версія з тим самим тілом; необов'язкове, ≤ 200 символів). **Discard** скидає чернетку. Save неактивна, якщо змін немає або якесь обов'язкове поле порожнє. Опис обов'язковий (`SkillInput`), тому на ньому `*`, хоча на макеті зірочки немає. |
| C3 | Підказка під Description: **«Write it as a directive — this is the skill's interface. E.g. "Flag new branches that no test exercises."»** |
| C4 | **Редактор тіла** — компонент `CodeTextarea`: `<textarea>` моноширинним шрифтом із колонкою номерів рядків, яка синхронно прокручується. Без підсвітки синтаксису й без нової залежності. Шапка: іконка файлу, `<name>.md`, бейдж **unsaved**, коли тіло змінене, праворуч — токени. |
| C5 | **Токени:** для збереженого тіла — `body_tokens` з сервера (`166 tokens`); для зміненого — `~N tokens`, де `N = ceil(chars / 4)`. Знак `~` чесно позначає оцінку. |
| C6 | Перехід на іншу вкладку або інший скіл з незбереженими змінами → `confirm("Discard unsaved changes?")`. |
| C7 | Імпортований і ще не ввімкнений скіл (`imported_*`, `enabled = false`) → банер над формою: «Imported skill — read the body before enabling. Its text becomes instructions in the agent's prompt. Files from the archive were never executed.» |
| C8 | **Видалення:** кнопка Delete внизу Config (danger, ghost), confirm «Delete "X"? It is linked to N agents — they will stop using it.» Після видалення → `/skills`. |
| C9 | `/skills/new`: ті самі поля, тип за замовчуванням `custom`. Save → `POST /skills` (`source: 'manual'`) → `/skills/[id]?tab=config`. Помилки 422 показуються inline над кнопками. |

## 6. Вкладка Preview

- Заголовок «Preview», підзаголовок **«Rendered as the reviewing agent receives it.»**
- Вміст, як на макеті, — **тіло** скіла, оформлене як документ (`<Markdown variant="document">`: заголовки, списки, блоки коду). Якщо тіло не починається із заголовка, заголовком стає назва скіла (`previewDocument` у `lib/skills.ts`). Під карткою — примітка, що агент отримує ще й назву та опис.
- Якщо скіл вимкнений — примітка «Disabled — this block is not injected into any prompt.»
- Показується збережена версія, а не чернетка Config.

## 7. Вкладка Stats

```
USED BY        PULL FREQUENCY      ACCEPT RATE (74)      FINDINGS (30D)
3 agents       71%                 74%                   96

⚙ AGENTS USING THIS SKILL            ◇ FINDINGS BY CATEGORY
Security Reviewer        Open        (donut)  ■ security 52
Performance Reviewer     Open                 ■ bug      20
Custom Mentor            Open                 ■ perf     16
                                              ■ style    12   (■ test 0 — сховано, якщо 0)
Counted from runs in the last 30 days where this skill was in the prompt —
correlation, not attribution.
```

| # | Правило |
|---|---|
| S1 | Дані — `GET /skills/:id/stats`. Чотири плитки; Accept rate має кільце `CircularScore`. `null` → «—» і підпис «No runs yet» / «No reviewed findings yet». |
| S2 | «Agents using this skill»: ім'я + **Open** → `/agents/[id]?tab=skills`. Порожній список → «Not linked to any agent». |
| S3 | **Донат показує кількість знахідок, без `$`** (D10). Категорії з нулем не показуємо. Кольори — з категоріальної палітри `vendor/ui/charts`. Усі нулі → `EmptyState` «No findings in the last 30 days». |
| S4 | Під графіками — приглушений рядок про кореляцію (D10). |

## 8. Вкладка Versions

```
Version history [5 versions]
Every save snapshots the body so eval runs stay reproducible against the exact text they scored.
┌ v5  Tightened scope rule; cap at 5 high-signal findings                 ● Current ┐
│     2026-05-30                                                                     │
┌ v4  Added Tests dimension                                    [👁 Diff] [↺ Restore] ┐
│     2026-05-09                                                                     │
```

| # | Правило |
|---|---|
| V1 | `GET /skills/:id/versions`, від новішої до старішої. Рядок: чип `vN`, підпис (`message`, або «No message» приглушено), дата `YYYY-MM-DD`. Поточна версія має бейдж **● Current** і не має кнопок. |
| V2 | **Diff** → `Modal` з порядковим diff тіла `vN → поточне`: додані рядки на `--ok-bg`, видалені — на `--crit-bg`, незмінені згорнуті з контекстом ±3 рядки. Хелпер `lineDiff(a, b)` — чистий LCS у `lib/skills.ts`, без залежності, з unit-тестами. |
| V3 | **Restore** → confirm «Restore v3? This creates v6 with v3's body; nothing is deleted.» → `POST /skills/:id/restore` → оновити шапку (`v6`), Config і список версій. |
| V4 | Restore недоступний, коли в Config є незбережені зміни (tooltip «Save or discard your changes first»). |

## 9. Імпорт

`ImportSkillModal` (з меню Add Skill), два кроки:

```
Крок 1  ⚠ A skill is instructions for the agent. An imported skill is someone else's
          instructions in your agent's prompt — read it before enabling. Files are never executed.
        [ Choose .md or .zip … ]   max 1 MB
Крок 2  Core: my-skill/SKILL.md
        ⚠ No "description" in frontmatter — write one before saving.
        Name [edge-cases]  Type [rubric ▾]  Description [Flag tested functions …]
        Body (read-only, <Markdown>) …
        Ignored (not read, not executed): scripts/run.sh, helper.py
                                   [Back]  [Save as disabled skill]
```

| # | Правило |
|---|---|
| I1 | `accept=".md,.markdown,.zip"`. Файли > 1 MB відсікаються на клієнті. `FileReader` → base64 → `POST /skills/import/preview`. |
| I2 | Прев'ю показує `core_file`, `warnings`, редаговані name / type / description, тіло лише для читання і `ignored_files`. |
| I3 | Збереження відбувається **тільки** кнопкою «Save as disabled skill» → `POST /skills { …, source: 'imported_file' }`. Back або закриття нічого не зберігають. |
| I4 | Помилка 422 показується на кроці 1 з причиною; можна обрати інший файл. |
| I5 | Після збереження → `/skills/[id]?tab=config` з банером C7 і toast «Imported "X" — disabled until you enable it». |

## 10. Вкладка Skills у редакторі агента

Цей макет не змінився:
```
Skills  [3 of 6 enabled]                                   [🔍 Filter skills…]
Order matters — earlier skills appear earlier in the assembled prompt. Drag to reorder.
┌ ≡ [✓] pr-quality-rubric                                          [rubric]   ┐
┌ ≡ [✓] phantom-api-gate                       [Disabled — turn on in Skills] [security] ┐
┌   [ ] no-then-chains                                             [convention]┐
```

| # | Правило |
|---|---|
| T1 | Список — усі скіли воркспейсу. Спершу прив'язані в порядку `order`, потім неприв'язані за назвою. Свідоме відхилення від макета, де невідмічені стоять упереміш: за D1 позиція є лише в прив'язаного скіла. |
| T2 | Чекбокс = прив'язка. Кожна зміна → `POST /agents/:id/skills { skill_ids }` з усім упорядкованим набором. |
| T3 | Перетягування — лише серед прив'язаних: нативний HTML5 DnD + `Alt+↑ / Alt+↓` на сфокусованому рядку. Після drop — той самий `POST`. |
| T4 | `N of M enabled`: N — прив'язані з `enabled = true` (ті, що підуть у промпт), M — усі скіли воркспейсу. |
| T5 | Прив'язаний, але глобально вимкнений скіл має напис-посилання **Disabled — turn on in Skills** на Config цього скіла. Назва в рядку — посилання на `/skills/[id]`. |
| T6 | Поки активний фільтр, перетягування вимкнене. |
| T7 | Оптимістичне оновлення з відкатом при помилці. Інвалідуються `agentSkills(id)`, `agents()`, `skills()`. |
| T8 | Скілів немає → `EmptyState` з посиланням на `/skills`. |

## 11. Лічильники агентів і траса

- `AgentsListView` і ліва колонка `agents/[id]` передають `skillCount={a.skill_count}`.
- `PromptBlock` отримує проп `meta?: string`. Для блоку Skills це `~{skills_tokens} tokens`; для старої траси (`null`) нічого не показуємо.

## 12. Дані та структура

- `lib/hooks/skills.ts`:
  - запити: `useSkills`, `useSkill`, `useSkillVersions`, `useSkillStats`, `useAgentSkillLinks`;
  - мутації: `useCreateSkill`, `useUpdateSkill`, `useDeleteSkill`, `useRestoreSkillVersion`, `usePreviewSkillImport`, `useSetAgentSkills`.
- `lib/hooks/keys.ts`: `skills()`, `skill(id)`, `skillVersions(id)`, `skillStats(id)`, `agentSkills(agentId)`.
  - Збереження або restore інвалідує `skill`, `skillVersions`, `skills`.
  - Перемикач `enabled` інвалідує `skill`, `skills`, `agentSkills(*)`.
- `lib/skills.ts` (чисті функції, з тестами): `SKILL_TYPE_COLOR`, `SOURCE_LABEL`, `acceptColor`, `previewDocument`, `approxTokens`, `lineDiff`, `orderForAgentTab`.
- Структура за скілом `frontend-ui-architecture`, зразок — `app/agents/`:
  ```
  app/skills/page.tsx · app/skills/new/page.tsx · app/skills/[id]/page.tsx
  app/skills/_components/{SkillsList,SkillCard,ImportSkillModal}/
  app/skills/[id]/_components/SkillEditor/_components/{ConfigTab,PreviewTab,StatsTab,VersionsTab,VersionDiffModal}/
  components/code-textarea/   ← reusable (з номерами рядків)
  app/agents/[id]/_components/AgentEditor/_components/SkillsTab/
  ```
- `components/` і `lib/` не імпортують з `app/` (ESLint).
- `messages/en/skills.json` переписати під §3–§9; нові ключі вкладки агента — в `agents.json`.

## 13. Acceptance criteria (client)

- [ ] **AC-C1** `/skills`: картки з типом, джерелом, `N agents · X% pull · Y% accept`; `null` → «—». Перемикач змінює `enabled` і не відкриває скіл.
- [ ] **AC-C2** Клік по картці відкриває редактор; вкладка зберігається в `?tab=` і переживає перезавантаження.
- [ ] **AC-C3** Config: зміна тіла показує **unsaved** і `~N tokens`; Save з «Version message» → чип `v{n+1}`, токени знову без `~`. Discard повертає збережене.
- [ ] **AC-C4** Без опису зберегти не можна; підказка про директивний опис видна.
- [ ] **AC-C5** Preview показує збережене тіло як оформлений документ і примітку, що агент отримує ще назву й опис.
- [ ] **AC-C6** Stats: плитки, список агентів з Open, донат у кількостях без `$`, рядок про кореляцію; порожній стан без прогонів.
- [ ] **AC-C7** Versions: список з Current; Diff показує додані й видалені рядки; Restore створює нову версію, старі не зникають.
- [ ] **AC-C8** Evals і Run on evals видні, але неактивні, з tooltip L06.
- [ ] **AC-C9** Import `.md` / `.zip` → прев'ю з ignored files → Save → вимкнений скіл з банером C7. Закриття прев'ю нічого не створює.
- [ ] **AC-C10** Вкладка Skills агента: прив'язка, перетягування й `Alt+↑/↓` змінюють порядок, і він переживає перезавантаження; `N of M enabled`; напис «Disabled — turn on in Skills».
- [ ] **AC-C11** `AgentCard` показує `N skills`, і число оновлюється без перезавантаження.
- [ ] **AC-C12** Траса прогону зі скілами показує `~N tokens` на блоці Skills; стара траса не ламається.
- [ ] **AC-C13** Тіло з `<script>`, `<img src=…>`, `javascript:` у Preview / Import / Diff рендериться інертно (diff — як текст).
- [ ] **AC-C14** Незбережені зміни + перехід на інший скіл → підтвердження.

## 14. Тести і перевірка

- RTL + Vitest з мокнутим `fetch` (скіл `react-testing-library`):
  - `lib/skills.ts`: `lineDiff`, `previewDocument`, `orderForAgentTab`, `acceptColor`;
  - `ConfigTab`: unsaved, `~` токени, Save з `version_message`, Discard;
  - `VersionsTab`: Current, confirm Restore → `POST`;
  - `StatsTab`: `null`-стани, без `$`;
  - `ImportSkillModal`: два кроки, Save з `source: 'imported_file'`;
  - `SkillsTab`: порядок, toggle, `Alt+↓`;
  - `SkillCard`: перемикач не навігує.
- Далі: `pnpm lint`, `pnpm exec tsc --noEmit`, `next build`. Client INSIGHTS: зелені тести не ловлять злам білду від value-імпорту з shared.
- E2E (`e2e/`, hermetic): створити скіл → відредагувати (v2) → прив'язати до агента → прогін → у трасі є блок Skills → Stats показує Used by 1.
- Ручна перевірка в браузері за контрольним експериментом (server spec §10.3).

## 15. План реалізації (client)

| # | Крок | Залежить від |
|---|---|---|
| C1 | Копія контрактів (разом із server S1) | — |
| C2 | `keys.ts`, `lib/hooks/skills.ts`, `lib/skills.ts` + тести | C1 |
| C3 | Навігація SKILLS LAB; маршрути `/skills`, `/skills/new`, `/skills/[id]` | — |
| C4 | Список і `SkillCard` | C2, server S6 |
| C5 | Шапка + `ConfigTab` + `CodeTextarea` | C4 |
| C6 | `PreviewTab` | C5 |
| C7 | `VersionsTab` + `VersionDiffModal` | C5 |
| C8 | `StatsTab` | C4, server S8 |
| C9 | `ImportSkillModal` | C4 |
| C10 | Вкладка Skills агента + `skillCount` | C2, server S7 |
| C11 | `PromptBlock.meta` | server S8 |
| C12 | i18n, тести, lint / build, e2e, ручна перевірка | усе вище |
