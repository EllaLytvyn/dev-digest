# API Contract Reviewer v2: створюємо на UI

Усе старе лишається. Нові скіли мають кінцівку `-v2`, тому нічого не переплутається.
Час: 20–30 хвилин. Чотири запуски моделі мають коштувати кілька центів.

**Як копіювати довгий текст:** відкрийте файл у VS Code, натисніть Cmd+A, потім Cmd+C.

## Крок 1. Створити три скіли вручну

Для кожного скіла: **Skills → Add Skill → Create skill**, заповнити поля, кнопка **Create skill**.

### Скіл 1

| Поле | Що вставити |
|---|---|
| Name | `breaking-change-v2` |
| Description | текст нижче |
| Type | `security` |
| Skill body | увесь файл [breaking-change-v2.md](./breaking-change-v2.md) |

```text
Flag every removed, renamed or moved public route, parameter or exported function that existing callers still rely on.
```

### Скіл 2

| Поле | Що вставити |
|---|---|
| Name | `response-schema-v2` |
| Description | текст нижче |
| Type | `security` |
| Skill body | увесь файл [response-schema-v2.md](./response-schema-v2.md) |

```text
Flag any change to the shape of an existing response: removed or renamed fields, changed types, or a required field that may now be missing.
```

### Скіл 3

| Поле | Що вставити |
|---|---|
| Name | `semver-discipline-v2` |
| Description | текст нижче |
| Type | `security` |
| Skill body | увесь файл [semver-discipline-v2.md](./semver-discipline-v2.md) |

```text
Flag a breaking API change that ships without a major version bump or a new API version.
```

**Перевірка:** на сторінці Skills є три нові картки `security`, підпис «Manual · v1», перемикач увімкнений.

## Крок 2. Імпортувати четвертий скіл

1. **Skills → Add Skill → Import from file**.
2. **Choose .md or .zip…** → файл `docs/labs/m2-conventions/v2/deprecation-policy-v2.md`.
3. Прочитайте текст у прев'ю. Назва, тип і опис заповняться самі. Поки нічого не збережено.
4. **Save as disabled skill**.
5. Відкриється сторінка скіла. Увімкніть **Enabled**.

**Перевірка:** на картці «Imported · v1», перемикач увімкнений. Якщо забути пункт 5, рев'ю не побачить цей скіл.

## Крок 3. Створити агента

**Agents → Add Agent → Create from scratch**.

| Поле | Що вставити |
|---|---|
| Name | `API Contract Reviewer v2` |
| Description | `Finds problems with the API in a pull request.` |
| Provider | `openrouter` (спочатку там стоїть `openai`, змініть) |
| Model | `deepseek/deepseek-v4-flash` |
| System prompt | увесь файл [agent-prompt.md](./agent-prompt.md) замість тексту, що там є |

Кнопка **Create agent**. Скіли поки **не** додавайте.

**Перевірка:** угорі сторінки агента написано `openrouter/deepseek/deepseek-v4-flash`.

## Крок 4. Рев'ю без скілів, двічі

1. Угорі ліворуч оберіть `burnjohn/quick-blog`.
2. **Pull Requests**, фільтр **All**, відкрийте **PR #7**. Він закритий, це нормально.
3. **Run Review → API Contract Reviewer v2**. Не натискайте «Run all enabled agents»: запустяться всі агенти.
4. Дочекайтеся кінця, відкрийте вкладку **Agent runs**, запишіть результат у таблицю нижче.
5. Повторіть ще раз. Модель щоразу відповідає трохи інакше.

## Крок 5. Додати скіли

**Agents → API Contract Reviewer v2 → вкладка Skills**. У полі пошуку введіть `v2` і поставте галочки в такому порядку:

1. `breaking-change-v2`
2. `response-schema-v2`
3. `semver-discipline-v2`
4. `deprecation-policy-v2`

Потім очистіть пошук. Порядок можна змінити перетягуванням.

**Перевірка:** чотири нові скіли вгорі списку, біля жодного немає «Disabled».

## Крок 6. Рев'ю зі скілами, двічі

Повторіть крок 4. Потім відкрийте трасу: **Agent runs → Open run trace & logs → Prompt assembly → Skills (dynamic)**.

**Перевірка:** у блоці чотири скіли з `-v2` і показано кількість токенів.

## Таблиця результатів

| | Без скілів 1 | Без скілів 2 | Зі скілами 1 | Зі скілами 2 |
|---|---|---|---|---|
| Усього знахідок | | | | |
| CRITICAL | | | | |
| WARNING | | | | |
| Видалено `POST /add-comment` | | | | |
| Видалено `POST /comments` | | | | |
| Змінено адмінські роути коментарів | | | | |
| Видалено методи `commentApi` | | | | |
| У відповіді зникло поле `count` | | | | |
| Є знахідка про версію (semver) | | | | |
| Радить позначити deprecated | | | | |
| Токени на вхід | | | | |
| Ціна | | | | |

Ставте «так», «ні» або рівень знахідки. У PR #7 усі ці зміни справді є.

**Що написати у висновку:**
- що скіли знайшли нового;
- що змінилося в рівнях і порадах;
- чого скіли не змінили або зробили гірше.

Якщо різниці немає, так і напишіть. Це теж результат.

## Якщо щось не так

| Що бачите | Що зробити |
|---|---|
| Скілів немає в трасі | увімкніть їх на сторінці Skills |
| «Disabled — turn on in Skills» | клікніть на напис і ввімкніть скіл |
| Помилка моделі або ключа | перевірте Provider: має бути `openrouter` |
| PR #7 не видно | фільтр **All**, потім оновіть сторінку |
| У списку PR немає `quick-blog` | оберіть його в перемикачі вгорі ліворуч |
