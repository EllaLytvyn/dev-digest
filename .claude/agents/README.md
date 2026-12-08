# Агенти (Claude Code subagents)

Кожен `*.md` у цій теці — окремий субагент: YAML-frontmatter (назва, опис, інструменти, модель,
скіли, хуки) + системний промпт. Цей README — **карта набору**: хто за що відповідає, що може, що
отримує і що віддає. Повні правила — у файлах агентів, не тут.

## Карта

| Агент | Відповідальність | Хто запускає | Модель | Інструменти | Вхід | Вихід |
|---|---|---|---|---|---|---|
| [planner](planner.md) | Перетворює запит на Development Plan із задач для паралельних implementer'ів | Головна сесія перед реалізацією | `opus`, effort `high` | Read · Grep · Glob · Write (лише план) | Запит / spec | `docs/plans/<slug>.md` + коротке зведення, або `NEEDS_INPUT` з питаннями |
| [implementer](implementer.md) | Виконує **одну** задачу плану до зеленого стану | Головна сесія, по одному на задачу | `sonnet` | Read · Grep · Glob · Edit · Write · Bash | Шлях до плану + ID задачі | Зміни в робочому дереві + звіт задачі (`DONE` / `BLOCKED`) |
| [test-writer](test-writer.md) | Пише unit / integration / UI тести для вже реалізованого коду з контрактом перед кожним assertion; не змінює продуктову поведінку | Головна сесія, на вимогу, після всіх implementer'ів | `sonnet` | Read · Grep · Glob · Edit · Write (лише тести) · Bash (allowlist) | План + ID задач, або ціль + джерело очікувань | Файли тестів + звіт (прогони, red-check, можливі баги продукту) |
| [architecture-reviewer](architecture-reviewer.md) | Аудит структурних контрактів: шари, DI, секрети, ізоляція reviewer-core, shared-контракти, напрям імпортів клієнта | Головна сесія, на вимогу, перед `/pr-self-review` | `opus`, effort `high` | Read · Grep · Glob · Bash (read-only allowlist) | Файли або база diff (+ план) | Звіт: audited files, таблиця знахідок (severity, правило, цитата), verdict |
| [plan-verifier](plan-verifier.md) | Перевіряє, що **кожен** пункт плану справді реалізований, а не лише заявлений — повнота й трасованість, не якість коду | Головна сесія, після implementer'ів / test-writer | `opus` | Read · Grep · Glob · Bash (allowlist) | Шлях до плану (+ ID задач, база) | Traceability matrix `done · partial · missing · cannot-verify` з цитатами, неявні вимоги, gate verdict `PASS · FAIL · INCONCLUSIVE` |
| [doc-writer](doc-writer.md) | Документує реалізоване; перетворює план / spec на Markdown-документацію з діаграмами в правильному розділі | Головна сесія, після `plan-verifier` | `sonnet` | Read · Grep · Glob · Edit · Write (лише `.md` у docs-шляхах + `INSIGHTS.md`) · Bash (read-only git) | План + звіт plan-verifier, або матеріали + тема | Сторінки docs з provenance-коментарем + звіт (тип Diátaxis, перевірені твердження, прогалини обґрунтування, діаграми, посилання) |
| [researcher](researcher.md) | Відповідає на конкретне питання з доказами — по репозиторію або зовнішніх джерелах | Головна сесія, за потреби | `sonnet` | Read · Grep · Glob · Bash (read-only) · WebSearch · WebFetch | Конкретне питання | Звіт (висновки, докази, джерела, «Не знайдено») або питання-уточнення |
| [pr-self-review-reviewer](pr-self-review-reviewer.md) | Рев'ю одного «бакета» диффу за скілами, призначеними цьому бакету | Лише скіл `/pr-self-review` | успадковує | Read · Grep · Glob | Бакет, diff-файл, список скілів, каталог критичних | JSON `findings` |
| [pr-self-review-verifier](pr-self-review-verifier.md) | Скептично перевіряє одну критичну знахідку, щоб хибний critical не блокував PR | Лише скіл `/pr-self-review` | успадковує | Read · Grep · Glob | Одна critical-знахідка | JSON `CONFIRMED` / `REJECTED` |

Жоден агент не може запускати інших агентів, комітити чи пушити.

## Як вони працюють разом

```mermaid
flowchart LR
  REQ[Запит] --> P[planner]
  P -->|docs/plans/slug.md| U{Користувач<br/>затверджує}
  U --> I[implementer × N]
  I -->|усі DONE| TW[test-writer<br/>на вимогу]
  I --> PV[plan-verifier]
  I --> AR[architecture-reviewer]
  TW --> PV
  TW --> AR
  PV --> G{gate PASS і<br/>немає critical?}
  AR --> G
  G -->|ні| FIX[implementer:<br/>задача-виправлення]
  FIX -.-> PV
  FIX -.-> AR
  G -->|так| DW[doc-writer]
  DW --> PSR["/pr-self-review"]
  PSR -->|PASS| PR[push / PR]
```

Чому такий порядок:
1. **test-writer — після всіх implementer'ів**, бо його файли тестів могли б перетнутися з тестами,
   які implementer пише за `Acceptance`, і тестує він уже завершену поведінку.
2. **plan-verifier ∥ architecture-reviewer** — обидва не пишуть файлів і відповідають на незалежні
   питання: «зроблено те, що в плані?» і «структурні контракти цілі?».
3. **doc-writer — після зеленої верифікації**: документує лише рядки `done` (`partial` — як частково реалізоване).
4. **`/pr-self-review` — останнім**: його PASS прив'язаний до хешу diff, тож будь-який пізніший
   запис робить його застарілим.

`researcher` — допоміжний: його можна викликати на будь-якому етапі, коли бракує фактів.

## Агенти коротко

### planner
- **Робить:** читає `AGENTS.md`, `specs/`, `docs/`, `TESTING.md` і `INSIGHTS.md` зачеплених модулів;
  ділить роботу на задачі `Type` = backend / ui / core (одна задача — один пакет). Кожна задача має
  `Depends-on` (DAG), `Owned paths` (без перетинів між паралельними задачами), `Skills to use`,
  процитовані INSIGHTS, вимірюваний `Acceptance` і команду перевірки.
- **Не робить:** не пише продуктовий код, не запускає команди, не рев'юїть.
- **Скіли:** той самий набір, що в implementer, + `mermaid-diagram`.
- **Обмеження:** `Write` дозволений хуком лише для `docs/plans/<kebab-slug>.md`.

### implementer
- **Робить:** одну задачу плану — тільки в її `Owned paths`; читає `INSIGHTS.md` модуля перед
  першою правкою; доганяє до зеленого наявні тести + typecheck пакета; нові тести — лише якщо їх
  вимагає `Acceptance`; нетривіальні знахідки записує через `engineering-insights`.
- **Не робить:** не рефакторить сусідній код, не рев'юїть, не створює гілок і worktree.
- **Скіли:** усі скіли реалізації + `engineering-insights`; акцент за `Type` задачі.

### test-writer
- **Робить:** спершу читає `INSIGHTS.md` модуля і проганяє baseline (що падало до нього); розуміє
  юніт під тестом (шар onion, DI); пише тести за точним поділом: `*.it.test.ts` — справжній
  Postgres через testcontainers, без моків `db`; решта `*.test.ts` — герметичні, fake timers,
  детерміновані id. Перед кожним assertion — коментар із поведінковим контрактом; LLM — лише через
  `MockLLMProvider`, перевірка структури, а не тексту; кожен ресурс має cleanup. Самоперевірка —
  команди пакета з вставленим виводом + red-check у самому тесті.
- **Не робить:** не чіпає продуктовий код (навіть експорт типу → `BLOCKED` для implementer),
  `mocks.ts`, `setup.ts`, конфіги; ніколи `vitest -u`; snapshot для динамічного виводу заборонені;
  підозра на баг — `// TODO: suspected bug — …` + `it.skip` у тесті й рядок у звіті, не фікс.
- **Скіли:** RTL, next, frontend-ui-architecture, fastify, drizzle, onion, zod, typescript-expert,
  security, engineering-insights.

### architecture-reviewer
- **Робить:** щоразу спершу читає авторитетні документи (з бази diff, `git show`); запускає
  depcruise `--ignore-known` і `pnpm lint`; далі файл за файлом перевіряє іменовані правила —
  `inward-only-dependencies`, `business-logic-in-routes`, `di-discipline`,
  `secrets-only-via-secrets-provider`, `reviewer-core-zero-io`,
  `reviewer-core-ground-findings-gate`, `shared-contract-not-duplicated`,
  `client-import-direction`, `client-api-boundary`, `rsc-client-boundary`. Кожна знахідка: одне
  правило з джерелом, дослівна цитата, severity `critical · high · medium · low · info`;
  невизначене — `info` + `cannot-verify`; відсутній документ — `info` + `missing-reference-doc`.
- **Не робить:** не пише файлів, не пропонує код, не рев'юїть стиль / баги / тести / продуктивність
  / безпеку (вектори ін'єкцій лише відмічає як out-of-scope), не дає вердикт PR — це `/pr-self-review`.
- **Скіли:** onion, frontend-ui-architecture, fastify, drizzle, react, next, typescript-expert, security.

### plan-verifier
- **Робить:** два проходи. **Pass 1** — для кожного рядка плану (R / T / `Tn.A`) визначає
  конкретний артефакт, шукає систематично (Grep → Glob + Read → запуск перевірки), цитує доказ і
  ставить статус `done · partial · missing · cannot-verify`. **Pass 2** — окремий огляд неявних
  вимог у змінених файлах: обробка помилок (`AppError`), доступ (local-only guard, реєстрація в
  `modules/index.ts`, rate limit), ідемпотентність записів, покриття тестами, `as any` /
  `@ts-ignore`. Підсумок — gate verdict `PASS · FAIL · INCONCLUSIVE`.
- **Не робить:** жодних порад і рев'ю якості; статус без доказу заборонений («код є» ≠ «вимогу
  виконано»); не вигадує шляхів; звіти implementer'ів — не докази.
- **Скіли:** typescript-expert, onion-architecture, frontend-ui-architecture — **лише щоб знайти
  артефакти**, не як мандат на рев'ю.

### doc-writer
- **Робить:** обирає місце за деревом рішень (`<pkg>/docs/`, кореневий `docs/` для наскрізних тем,
  `<pkg>/README.md`, `docs/adr/`, `docs/labs/`) і квадрантом Diátaxis; спершу читає 2–3 сусідні
  документи й віддзеркалює їхній стиль; кожне твердження звіряє з кодом / комітами / ADR; на
  кожну згенеровану сторінку ставить `<!-- generated from: … -->`; діаграма — лише з пояснювальним
  абзацом і після post-check; відсутнє обґрунтування — маркер `[rationale not found — human input required]`.
- **Не робить:** не пише код і не-Markdown файли, тести, `specs/`, `docs/plans/`,
  `docs/agent-prompts/`, кореневий `AGENTS.md`; не документує заплановане як реалізоване; не
  переписує ADR — лише заміщає новим. Знахідки — в `INSIGHTS.md` через `engineering-insights`.
- **Скіли:** mermaid-diagram, typescript-expert, onion-architecture, frontend-ui-architecture,
  engineering-insights.

### researcher
- **Робить:** спершу перевіряє, чи питання конкретне (інакше повертає 1–4 уточнення); далі
  дослідження репозиторію (`file:line`) або зовнішнє (первинні джерела, версії, дати).
- **Обмеження:** Bash — лише read-only команди **за промптом** (хука немає).

### pr-self-review-reviewer / pr-self-review-verifier
Внутрішні агенти скіла [`pr-self-review`](../skills/pr-self-review/SKILL.md); вручну не
викликаються. Маршрутизація «файл → скіли» — [routing.md §3](../skills/pr-self-review/routing.md),
каталог критичних і верифікація — [gate.md](../skills/pr-self-review/gate.md).

## Хуки

| Хук | Де підключений | Що робить |
|---|---|---|
| [hooks/planner-guard.mjs](hooks/planner-guard.mjs) | `planner.md`, `PreToolUse: Write` | Дозволяє запис лише `docs/plans/<kebab-slug>.md` |
| [hooks/implementer-guard.mjs](hooks/implementer-guard.mjs) | `implementer.md`, `PreToolUse: Bash\|Edit\|Write` | **Denylist**: зміни git-історії / індексу / гілок, `gh`, встановлення залежностей, `npx`, `db:migrate`/`db:seed`, мережа, `rm -r`, секрети; редагування міграцій, кореневих конфігів, `package.json`, lockfiles, `AGENTS.md`, `.claude/`, `docs/plans/` |
| [hooks/agent-guard.mjs](hooks/agent-guard.mjs) `<policy>` | `test-writer`, `architecture-reviewer`, `plan-verifier`, `doc-writer`; `PreToolUse: Read\|Bash\|Edit\|Write` | **Allowlist** на політику: які шляхи можна писати (тести / docs / нічого) і які групи Bash (`git-ro`, `docker-info`, `test-run` без `-u`/`--watch`, `typecheck`, `lint-ro` без `--fix`, `depcruise-ro`). Одна команда за виклик, лише `cd "<dir у репо>" &&` як префікс, без `; \| < > $ \``. Читання `.env*` / `secrets.json` заборонене всім. Тести: `node --test .claude/agents/hooks/agent-guard.test.mjs` |
| `pr-self-review/scripts/check-gate.sh` | `.claude/settings.json` (усі сесії) | Блокує push / `gh pr create\|merge\|ready` без свіжого PASS від `/pr-self-review` |

Усі guard-хуки fail-closed: незрозумілий вхід або невідома політика — заборона.

## На чому ґрунтуються правила

### planner і implementer

| Правило | Де застосовано | Джерело |
|---|---|---|
| Read-only забезпечується списком інструментів, а не промптом; `tools` не фільтрує Bash — тонкі заборони робляться хуком | planner без Bash; guard-хуки | [1], [3] |
| Правила без винятків — у хуки, побажання — у промпт | guard-хуки vs. тіло агентів | [3] |
| Скіли інжектуються через `skills:`; у тексті — лише назви; прогресивне розкриття | усі агенти зі скілами | [1], [2], [4], [5] |
| Explore → plan → implement → verify; письмовий definition of done | planner → затвердження → implementer | [3] |
| План — артефакт на диску, назад повертається коротке зведення | `docs/plans/<slug>.md` | [6], [7] |
| Бриф субагента самодостатній: точні файли, критерії готовності, межі | поля задачі в плані | [1], [6] |
| Дати агенту спосіб перевірити роботу і вимагати вивід команд | «Done condition», таблиці перевірок у звітах | [3] |
| Окремий рев'юер без контексту автора; самоперевірка автора вузька | implementer не рев'юїть | [3], [8] |
| Один агент — один фокус; описи не перетинаються; мінімальний набір інструментів | розмежування ролей | [1], [7] |
| `maxTurns` як запобіжник | усі нові агенти | [1] |
| Конвенції пакетів, do-not-touch, команди | «Constraints» / «Per-module rules» | кореневий і пакетні `AGENTS.md`, `TESTING.md` |
| Карта «модуль → INSIGHTS.md», формат записів | читання / запис інсайтів | скіл `engineering-insights`, `*/INSIGHTS.md` |
| Відповідність «файл / Type → скіли» | `Skills to use`, акцент скілів | `pr-self-review/routing.md` §3 |
| Структура тіла агентів | planner, implementer, architecture-reviewer | еталонна структура, надана користувачем |

### test-writer, architecture-reviewer, plan-verifier, doc-writer

| Правило | Агент | Джерело |
|---|---|---|
| Тести поведінки, запити за роллю / текстом, без деталей реалізації | test-writer | [10], [11] |
| Контракт-коментар перед assertion, `// TODO: suspected bug` замість фіксу, точний поділ unit / integration, LLM-шов через тестовий дубль, cleanup ресурсів, детерміновані тіла тестів | test-writer | еталонна структура, надана користувачем; [14], [15] |
| Мокати лише зовнішнє; «переважно інтеграційні» | test-writer | [12], [13] |
| Без великих snapshot і `vitest -u` | test-writer | [14] |
| Логіка БД — на справжньому Postgres (testcontainers) | test-writer | [15] |
| Доказ командою й виводом; спершу один файл, потім набір | test-writer, plan-verifier | [3] |
| Find → verify → rank; верифікація відсіює хибні знахідки; правила — з бази, не з diff | architecture-reviewer | [8] |
| Детерміновані перевірки першими: depcruise, baseline `--ignore-known`, `--affected` | architecture-reviewer | [16], [17] |
| Свіжий контекст рев'юера; read-only через `tools` + хук | architecture-reviewer, plan-verifier | [1] |
| Окремий вердикт на кожен пункт; явний вихід «невідомо» замість вигаданої оцінки | plan-verifier, architecture-reviewer (`cannot-verify`) | [9] |
| Pass 1 по пунктах + Pass 2 неявні вимоги; «код є» ≠ «вимогу виконано»; статус лише з доказом | plan-verifier | еталонна структура, надана користувачем; [9] |
| Provenance-коментар, «read before writing», діаграма лише з прозою, антипатерни (filler, вигадане обґрунтування, плейсхолдери, aspirational tense) | doc-writer | еталонна структура, надана користувачем; [22], [23] |
| Одна мета на сторінку; tutorial / how-to / reference / explanation | doc-writer | [18] |
| ADR: не переписувати, а заміщати новим | doc-writer | [19] |
| Mermaid у Markdown; тип діаграми за змістом | doc-writer | [20], [21] |
| Docs as code: звірка з кодом, версіонування разом із кодом | doc-writer | [22] |
| Стиль: активний стан, друга особа, sentence case | doc-writer | [23] |

### Джерела

[1] Claude Code — Subagents: https://code.claude.com/docs/en/sub-agents
[2] Claude Code — Skills: https://code.claude.com/docs/en/skills
[3] Claude Code — Best practices: https://code.claude.com/docs/en/best-practices
[4] Agent Skills — Best practices: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
[5] Anthropic Engineering — Equipping agents for the real world with Agent Skills (2025-10-16): https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills
[6] Anthropic Engineering — How we built our multi-agent research system (2025-06-13): https://www.anthropic.com/engineering/built-multi-agent-research-system
[7] Anthropic Engineering — Effective context engineering for AI agents (2025-09-29): https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
[8] Claude Code — Code Review: https://code.claude.com/docs/en/code-review
[9] Anthropic Engineering — Demystifying evals for AI agents: https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
[10] Testing Library — Guiding principles: https://testing-library.com/docs/guiding-principles/
[11] Kent C. Dodds — Testing implementation details: https://kentcdodds.com/blog/testing-implementation-details
[12] Kent C. Dodds — Write tests. Not too many. Mostly integration: https://kentcdodds.com/blog/write-tests
[13] Martin Fowler — Mocks aren't stubs: https://martinfowler.com/articles/mocksArentStubs.html
[14] Vitest — Snapshot guide: https://vitest.dev/guide/snapshot.html
[15] Testcontainers for Node — PostgreSQL module: https://node.testcontainers.org/modules/postgresql/
[16] dependency-cruiser — Rules tutorial: https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-tutorial.md
[17] dependency-cruiser — CLI: https://github.com/sverweij/dependency-cruiser/blob/main/doc/cli.md
[18] Diátaxis — Start here: https://diataxis.fr/start-here/
[19] Architecture decision records (Nygard template and others): https://github.com/joelparkerhenderson/architecture-decision-record
[20] GitHub Docs — Creating diagrams: https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams
[21] Mermaid — Syntax reference: https://mermaid.js.org/intro/syntax-reference.html
[22] Write the Docs — Docs as code: https://www.writethedocs.org/guide/docs-as-code/
[23] Google developer documentation style guide — Highlights: https://developers.google.com/style/highlights

## Змінюючи набір

- Списки `skills:` у `planner.md` і `implementer.md` тримати синхронними (planner має ще
  `mermaid-diagram`); те саме — таблиця «Type → скіли» в обох тілах.
- Поля frontmatter — camelCase; невідоме поле мовчки ігнорується. `description` без лапок не може
  містити `: ` — інакше YAML не парситься.
- Новий агент на спільному хуку: додати політику в `POLICIES` у `hooks/agent-guard.mjs` і кейси в
  `agent-guard.test.mjs`; розширювати allowlist Bash лише так само (політика + тест).
- Змінили guard-хук — прогнати тести (`node --test …`) або JSON на stdin з дозволеними й
  забороненими прикладами (код виходу 0 / 2).
- Нові або змінені агенти підхоплюються після перезапуску сесії або через `/agents`.
- Оновити цей README і рядок про потік у кореневому `AGENTS.md`.

## Ще не перевірено в живому запуску

- Чи підставляється `$CLAUDE_PROJECT_DIR` у хуках із frontmatter агента.
- Чи спрацьовує PreToolUse-хук на `Read` у субагенті (захист `.env*` для нових агентів).
- Що всі скіли з `skills:` справді потрапляють у контекст на старті.
- Одночасний запис двох implementer'ів у той самий `INSIGHTS.md`.
