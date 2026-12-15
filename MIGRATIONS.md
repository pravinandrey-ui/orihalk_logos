# Мажорные обновления зависимостей: статус

Миграции выполнены в рамках подготовки релиза 0.6.21. Ниже — что и как обновлено,
какие решения приняты и что осталось на будущее. Документ заменяет исходный план:
все пункты из него закрыты, кроме отдельно оговорённых.

## Миграции данных и форматов (состояние на 0.6.23)

Это не обновления пакетов, а версии форматов внутри приложения. Они уже применены
в рабочем дереве и собраны в `verify` (соответствующие стражи зелёные):

| Что | Версия | Что важно |
|---|---|---|
| Пайплайны | `PIPELINES_SCHEMA_VERSION = 12` | v12 переименовал встроенные пресеты (Полный, Черновик, Расширенный, Авторский, Проверка рукописи, Проверка мира, Смешанный канал, Внешний чат); id не меняются, «Лёгкий 20/80» и «Премиум» архивны, пользовательские копии и этапы сохраняются |
| Агенты | `AGENTS_SCHEMA_VERSION = 3` | снимает старое имя только у нетронутых встроенных агентов |
| Дефолтные промпты | версия 60 | правка текста требует бампа и `pnpm run prompts:hash` (обновляются базы отпечатков) |
| Книга | `BOOK_SCHEMA_VERSION = 5` | версия как базовая точка, без цепочки «починим старые книги» |
| Индекс книг | `BOOK_INDEX_VERSION = 6` | поля `storyCount`, `totalChars`, `wizardDraft`; старые записи достраивает `backfillBookIndex()` |
| Хранилище | драйвер IndexedDB v3 | перенос из localStorage идемпотентен, чужие ключи не трогаются |

Отдельно: режим «Я пишу сам» — рекомендация для новых проектов, но приложение не
меняет режим существующих проектов и не запускает непрерывную генерацию после
обновления. Подробности — [STORAGE.md](docs/STORAGE.md) и
[ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Итоговая таблица

| Пакет | Было → стало | Риск | Статус |
|---|---|---|---|
| `@types/node` | 22 → 26 | низкий | ✅ |
| `globals` | 15 → 17 | низкий | ✅ |
| `lucide-react` | 0.462 → 1.88 | средний | ✅ без правок кода |
| `sonner` | 1 → 2 | средний | ✅ UI e2e зелёный |
| `eslint-plugin-react-hooks` | 5 → 7 | средний | ✅ классические правила, compiler-набор отключён |
| `eslint` + `@eslint/js` | 9 → 10 | средний | ✅ вместе с `typescript-eslint` 8.74 и `react-refresh` 0.5.8 |
| `tailwind-merge` | 2 → 3 | средний | ✅ вместе с Tailwind 4 |
| `react-router-dom` | 6 → 7 | средний | ✅ future-флаги убраны |
| `zod` | 3 → 4 | высокий | ✅ схемы и тесты переведены |
| `tailwindcss` | 3 → 4 | высокий | ✅ CSS-first конфиг |
| `typescript` | 5.9 → 7.0 | высокий | ✅ side-by-side с TS 6 для eslint |

`pnpm audit --prod`: **0 известных уязвимостей** (было 5 в `react-router` 6.x и `zod` 3.x).

## Ключевые решения

### TypeScript 7 без API: side-by-side с TS 6

TypeScript 7.0 — нативный компилятор без программного API. `typescript-eslint`
пока импортирует API из пакета `typescript`, поэтому по рекомендации команды TS
установлены два алиаса:

```json
{
  "devDependencies": {
    "typescript": "npm:@typescript/typescript6@^6.0.2",
    "@typescript/native": "npm:typescript@^7.0.2"
  }
}
```

- `pnpm run typecheck` вызывает `tsc` из `@typescript/native` — быстрый TS 7.
- ESLint и `typescript-eslint` видят `typescript` (TS 6.0.2) и работают без
  ошибки «typescript-eslint does not support TS 7.0».
- `node_modules/.bin/tsc6` доступен, если понадобится именно TS 6 CLI.

В `tsconfig.app.json`/`tsconfig.json` удалён `baseUrl`: в TS 7 он запрещён.
`paths` теперь резолвятся относительно самого tsconfig, поэтому
`"@/*": ["./src/*"]` работает как раньше.

### ESLint 10 + react-hooks 7

`eslint-plugin-react-hooks@7` включил в `recommended` правила React Compiler
(`set-state-in-effect`, `refs`, `purity`, `immutability` и др.). Проект не
компилируется React Compiler, и эти правила давали ~140 срабатываний на
легитимной синхронизации состояния. В `eslint.config.js` оставлены классические
`rules-of-hooks` и `exhaustive-deps`; переход на compiler-набор — отдельная
задача, а не побочный эффект обновления пакета.

Остальные новые правила ESLint 10 исправлены по существу: `preserve-caught-error`
(добавлен `cause`), `no-useless-assignment` (инициализация перенесена в ветки).

### Tailwind 4

- `tailwind.config.ts` удалён; токены перенесены в `src/globals.css`:
  `@theme` — шрифты, `2xs`, тени, анимации, keyframes; `@theme inline` — цвета и
  радиусы, ссылающиеся на runtime-переменные темы.
- `darkMode: ["class"]` → `@custom-variant dark (&:where(.dark, .dark *))`.
- Кастомный вариант `phone:` → `@custom-variant phone` с `@media (max-width: 767px)`.
- `tailwindcss-animate` → `tw-animate-css`.
- PostCSS: `tailwindcss` + `autoprefixer` → `@tailwindcss/postcss`
  (`autoprefixer` больше не нужен, префиксы добавляет сам плагин).
- `tailwind-merge` 3 установлен вместе с Tailwind 4.

### Zod 4

- `z.record(z.unknown())` → `z.record(z.string(), z.unknown())` в
  `schemaBookIdea.ts`; `PromptAdapterResultSchema` получил явный ключ
  `z.string()`.
- `arrayOf(...)` в Zod 4 — это `ZodPipe` (`preprocess` → `ZodArray`), а не
  `ZodEffects`. Страж полноты диффа в тесте разворачивает `ZodPipe`/`ZodOptional`.
- `z.ZodTypeDef` удалён; `parseBatch` использует `z.ZodType<T, unknown>`.
- Все 3432 unit-теста схем и e2e разбора ответов LLM зелёные.

### React Router 7

Убраны `future={{ v7_startTransition, v7_relativeSplatPath }}` из `BrowserRouter`:
в v7 это поведение по умолчанию. Импорты и маршруты не менялись.

## Проверки

Выполнено после каждой группы и суммарно:

- `pnpm run verify` — typecheck, ESLint, все `lint:*` и unit-тесты: зелёный.
- `pnpm run build` — Vite, сборка зелёная.
- Визуальный e2e после Tailwind 4: `mobile-layout`, `ui-mode`, `workspace-chrome`,
  `header-editor-layout`, `generation-dialog-tokens`, `smoke` — зелёные.
- e2e разбора/импорта после Zod 4: `external-response-preview`,
  `setup-wizard-book-idea`, `library-import`, `prompt-adapter-excluded`,
  `wizard-structure-chat` — зелёные.
- Полный e2e `default` и `@heavy` — зелёные.

Точные числа кейсов смотрите в выводе прогона: документ не хранит счётчик, который
устаревает на первой же новой спеке.

## Что осталось на будущее

- **React Compiler-правила** (`react-hooks` 7): отдельная задача с рефакторингом
  эффектов синхронизации, затем включение compiler-набора и самого компилятора.
- **TypeScript 7.1+**: когда появится новый API и `typescript-eslint` поддержит
  TS ≥ 7.1, убрать side-by-side алиасы и оставить один `typescript`.
- **Опциональная интеграция `@typescript/native`**: пакет объявляет её в своих
  dev-зависимостях, а не как peer-требование; поэтому предупреждение установщика
  не влияет на lint.
