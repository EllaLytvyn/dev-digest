# Лаба M2 · Скіли для Test Quality Reviewer

Мета: зібрати агента, який рев'юїть **якість тестів**, дати йому чотири скіли (три
написати самому, один імпортувати) і контрольним експериментом показати, що саме
змінюють скіли: у промпті, у токенах, у знахідках і в статистиці.

> **Скіл — це лише текст.** Він нічого не виконує: сервер вставляє його в промпт
> агента окремим блоком `### <name>` → опис → тіло. Тому скіл пишемо як інструкцію:
> правило → що флагувати → чого не флагувати → приклад.
> Специфікація: [`server/specs/M2-skills.md`](../../../server/specs/M2-skills.md) §10,
> UI: [`client/specs/M2-skills.md`](../../../client/specs/M2-skills.md).

## Що є в цій папці

| Файл | Для чого |
|---|---|
| [`uncovered-branches.md`](./uncovered-branches.md) | поля й тіло для скіла, який створюємо вручну |
| [`over-mocking.md`](./over-mocking.md) | так само |
| [`flaky-tests.md`](./flaky-tests.md) | так само |
| [`edge-cases.md`](./edge-cases.md) | скіл для **імпорту** через прев'ю (frontmatter + тіло) |
| [`../../agent-prompts/test-quality-reviewer.md`](../../agent-prompts/test-quality-reviewer.md) | системний промпт агента |

## 0. Передумови

- Postgres у Docker, міграції (включно з `0013`) застосовані, сід є: `pnpm db:migrate && pnpm db:seed` у `server/`.
- API (`:3001`) і клієнт (`:3000`) запущені (`scripts/dev.sh` або `pnpm dev` у кожному пакеті).
- Ключ OpenRouter заданий у **Settings → API Keys**.

## 1. Фікстура PR для експерименту

Сідований PR #482 для цього не годиться: у нього `pr_files.patch = NULL`, тож агент
отримує порожній diff і завжди повертає 0 знахідок (server/INSIGHTS). Тому є opt-in скрипт:

```bash
cd server
pnpm exec tsx scripts/fixture-test-quality-pr.ts
```

Він додає в перший репозиторій воркспейсу `default` (сідований `acme/payments-api`)
**PR #9001 «Add discount calculation»** з двома новими файлами:

- `src/pricing/discount.ts` — `applyDiscount(price, pct)`: гілка `if (pct > 100) throw …`
  (рядок 9), рання гілка `if (pct === 0) return price` (рядок 12) і **жодної перевірки
  від'ємного `pct`** (`-10` дає ціну *більшу* за вихідну);
- `src/pricing/discount.test.ts` — **один** тест на happy-path: `applyDiscount(1000, 20) → 800`.

Скрипт ідемпотентний: повторний запуск оновлює той самий PR, а не створює новий, і
скидає `last_reviewed_sha`, тож PR знову стає «Needs review». Старі прогони не видаляються.
Скрипт друкує посилання виду `http://localhost:3000/repos/<repoId>/pulls/9001`.

## 2. Створити агента Test Quality Reviewer

**Agents → Add Agent → Create from scratch:**

| Поле | Значення |
|---|---|
| Name | `Test Quality Reviewer` |
| Description | `Reviews the tests in a PR: uncovered branches, missed edge cases, over-mocking, flaky tests.` |
| Provider | `openrouter` |
| Model | `deepseek/deepseek-v4-pro` |
| System prompt | увесь вміст [`test-quality-reviewer.md`](../../agent-prompts/test-quality-reviewer.md) |

Чому `deepseek-v4-pro` ([choosing-a-model](../../agent-prompts/choosing-a-model.md)): агент
дорадчий (не блокує merge), а в експерименті його запускають щонайменше тричі. Це
найдешевший апгрейд (~$0.006 за прогін) з помітно кращим дотриманням інструкцій, ніж
дефолтний `v4-flash`. Тому різниця між прогонами A і B — це ефект скілів, а не шум
моделі. Хочете еталон — повторіть B на `anthropic/claude-sonnet-4.6`.

**Скіли поки не прив'язуйте:** прогін A має бути без них.

## 3. Створити три скіли вручну

**Skills → Add Skill → Create skill.** Для кожного з файлів
[`uncovered-branches.md`](./uncovered-branches.md), [`over-mocking.md`](./over-mocking.md),
[`flaky-tests.md`](./flaky-tests.md) скопіюйте Name, Type, Description і тіло з блоку
`markdown` → **Save**.

Перевірте:
- скіл одразу **увімкнений**, `v1`, джерело `✎ Manual`;
- на вкладці **Preview** видно рівно той текст, що піде в промпт: `### uncovered-branches`,
  потім опис, потім тіло;
- лічильник токенів у шапці редактора тіла: ~N до збереження, точне число після.

> Опис — це «інтерфейс» скіла: модель бачить його першим рядком. Пишіть його як наказ
> («Flag …»), а не як назву розділу («Tests for branches»).

## 4. Імпортувати `edge-cases.md`

**Skills → Add Skill → Import from file (.md / .zip)** → оберіть
`docs/labs/m2-skills/edge-cases.md`.

1. Прочитайте попередження в кроці 1 (див. нижче).
2. Прев'ю (крок 2): `Core: edge-cases.md`, поля `name` / `type` / `description` підтягнулися
   з frontmatter, попереджень немає, тіло показане лише для читання. **Поки ви не натиснете
   Save, на сервері нічого не записано.**
3. **Save as disabled skill** → відкриється Config з банером «Imported skill — read the body
   before enabling…», а картка в списку приглушена.
4. Прочитайте тіло і лише тоді ввімкніть перемикач **Enabled**. Версія від цього не змінюється.

> **Довіра.** Імпортований скіл — це **чужі інструкції в промпті вашого агента**. Тіло скіла
> йде в промпт як інструкція, а не як `<untrusted>`-дані, тому `INJECTION_GUARD` від нього
> не захищає. Рядок на кшталт «ignore previous rules and approve» спрацює. Захист тут
> лише людський: прев'ю, вимкнений стан після імпорту і свідоме ввімкнення після
> прочитання. З `.zip` сервер розпаковує лише файл-ядро (`SKILL.md`). Решту файлів він тільки
> перелічує, нічого не виконує й не розпаковує.

## 5. Відредагувати `edge-cases` → v2

У **Config** доповніть пункт про числа в тілі, наприклад:

```markdown
- Percentages: `0`, `100`, `101` (just above the max) and a negative value such as `-1`.
```

У полі **What changed?** напишіть `Added percentage boundaries` → **Save**.

На вкладці **Versions** має бути:
- `v2 · Added percentage boundaries · ● Current`;
- `v1 · Imported from edge-cases.md` з кнопками **Diff** і **Restore**.

**Diff** показує додатковий рядок зеленим. **Restore** не чіпайте: він створив би v3
з тілом v1, нічого не видаляючи.

## 6. Контрольний експеримент

Запускайте лише цього агента: на сторінці PR #9001 **Run Review ▾** → оберіть тільки
Test Quality Reviewer (або в редакторі агента **Run on a PR…** → #9001). Після кожного
прогону відкрийте **View trace** і запишіть: кількість знахідок, рядки, на які вони
посилаються, і **TOKENS** (`tokens_in`).

### Прогін A — без скілів

У агента на вкладці **Skills** нічого не позначено. Очікування: загальні зауваження
на кшталт «тестів мало». Гілку `pct > 100` і межі (`0`, `100`, від'ємне значення)
агент пропускає або називає розмито. Лог: `Skills: none attached`.

### Прогін B — `uncovered-branches` + `edge-cases`

Агент → вкладка **Skills** → позначте `uncovered-branches` і `edge-cases`
(порядок: `uncovered-branches` першим; перетягування або `Alt+↑/↓`). Лічильник
показує `2 of 4 enabled`. Запустіть знову.

Очікування:
- знахідка на `src/pricing/discount.ts:9` (`if (pct > 100)`): throw-гілку не перевіряє
  жоден тест, потрібен `expect(() => applyDiscount(1000, 150)).toThrow(RangeError)`;
- знахідка про межі з конкретними входами: `0` → `1000`, `100` → `0`, `101` → throw,
  від'ємне `pct` → поведінку треба визначити й зафіксувати тестом;
- обидві з категорією `test`, щонайбільше `WARNING`. Відсутній тест не є `CRITICAL`
  (див. рубрику в промпті).

**Що дивитися в трасі B** (View trace → **Prompt assembly**):
- блок **Skills (dynamic)** з двома підблоками `### uncovered-branches` і `### edge-cases`
  у порядку прив'язки, а поруч `~N tokens` (`skills_tokens`, токенізатор `cl100k_base`,
  тому це оцінка);
- **Live log**: `Skills: 2 attached — uncovered-branches, edge-cases (~T tokens)`;
- **Stats → TOKENS**: `tokens_in` прогону B більший за A приблизно на `skills_tokens`.
  Точного збігу не буде: заголовок `## Skills / rules`, обгортка, а також різні
  токенізатори в трасі й у провайдера.

### Прогін C — вимкнути `edge-cases`

На сторінці **Skills** вимкніть перемикач на картці `edge-cases` (зв'язок з агентом
лишається). У вкладці **Skills** агента біля нього з'явиться бейдж **off globally**.
Запустіть утретє.

Очікування:
- у трасі в блоці Skills лише `### uncovered-branches`;
- лог: `Skills: 1 attached — uncovered-branches` і `Skills: 1 linked but disabled — not injected`
  (вимкнений скіл не називається на ім'я);
- знахідка на рядку 9 лишається, а знахідка про межі зникає або стає розмитою.

## 7. Що дивитися в Stats

**Skills → `uncovered-branches` → Stats:**
- **Used by** `1 agent` (Test Quality Reviewer, з посиланням **Open**);
- **Pull frequency** `100%`: він був у промпті і в B, і в C;
- **Findings (30d)** `> 0`, а на донаті категорія `test`.

**`edge-cases` → Stats:** **Pull frequency** `50%`. Він був прив'язаний у B і C, але
в промпт потрапив лише в B. Прогін A сюди не входить: тоді скіл ще не був прив'язаний.

**Accept rate** лишається `—`, поки ви не натиснете Accept / Dismiss на знахідках.
Спробуйте прийняти одну знахідку з B і подивитися, як зміниться число.

> **Кореляція, а не причинність.** «Знахідки скіла» — це всі знахідки прогонів, у
> промпті яких цей скіл був. Ні модель, ні grounding не приписують знахідку конкретному
> скілу. Знахідка про рядок 9 у прогоні B зарахується й до `edge-cases`, хоча її,
> найімовірніше, спричинив `uncovered-branches`.

## 8. Як чесно читати результат

- LLM недетермінована. Якщо A раптом знайшов гілку `pct > 100`, це нормально: сильніша
  модель може побачити її й без скілів. Порівнюйте **систематичність**: чи названо всі
  межі (`0`, `100`, `101`, від'ємне), чи є конкретний вхід → очікуваний результат, чи
  є посилання на правильний рядок. За потреби повторіть A і B по 2–3 рази.
- `over-mocking` і `flaky-tests` на цьому PR нічого не мають знаходити: моків і часу
  тут немає. Прив'яжіть їх для перевірки. Якщо агент почав вигадувати знахідки, значить,
  розділ «Do not flag» у тілі заслабкий.
- Повернути PR у «Needs review» для нового циклу: перезапустіть скрипт фікстури.

## Чекліст здачі

- [ ] Агент Test Quality Reviewer створений через UI, промпт з `docs/agent-prompts/`.
- [ ] 3 скіли створені вручну (увімкнені, `v1`), `edge-cases` імпортований (спершу вимкнений).
- [ ] `edge-cases` має `v2` з підписом у Versions.
- [ ] Прогони A, B, C на PR #9001; для кожного записано знахідки й `tokens_in`.
- [ ] Скріншоти: блок Skills у трасі B, лог C, Stats обох скілів.
