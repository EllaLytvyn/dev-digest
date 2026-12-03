# Домашнє M2 · Conventions Extractor і API Contract Reviewer

| Файл | Для чого |
|---|---|
| [`PR.md`](./PR.md) | опис PR і результат досліду |
| `breaking-change.md`, `response-schema.md`, `semver-discipline.md` | скіли, створені вручну |
| `deprecation-policy.md` | скіл для імпорту |
| [`v2/`](./v2/README.md) | тексти й кроки, щоб створити агента і скіли v2 на UI |
| [промпт агента](../../agent-prompts/api-contract-reviewer.md) | API Contract Reviewer |

## Сценарій відео (1–3 хвилини)

1. Угорі ліворуч оберіть `burnjohn/quick-blog`, потім меню **Conventions**.
2. Натисніть **Re-scan** і покажіть список правил із доказами.
3. Натисніть **Accept** на двох правилах і **Reject** на одному.
4. Натисніть **Create skill**. Покажіть, що прийняті правила в тексті є, а відхиленого немає.
5. Увімкніть **Enabled** і натисніть **Create skill** у вікні.
6. **Agents → General Reviewer → Skills**: поставте галочку біля нового скіла.
7. **Pull Requests**, фільтр **All**, **PR #7**, **Run Review → General Reviewer**.
8. **Agent runs → Open run trace & logs → Prompt assembly → Skills (dynamic)**: покажіть скіл і токени.
9. Скажіть: «Файли відбирає код, бо це дешевше, щоразу однаково і легко перевірити; модель лише шукає в них правила».

Рев'ю триває близько хвилини. Цей момент можна вирізати.

## Як створити агента заново

1. **Skills → Add Skill → Create skill**: три скіли, тип `security`, тексти з файлів вище.
2. **Skills → Add Skill → Import**: `deprecation-policy.md`. Потім увімкніть його, бо імпорт зберігає скіл вимкненим.
3. **Agents → Add Agent**: провайдер `openrouter`, модель `deepseek/deepseek-v4-pro`, промпт з файла.
4. Вкладка **Skills** агента: чотири галочки в порядку `breaking-change`, `response-schema`, `semver-discipline`, `deprecation-policy`.
