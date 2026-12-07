# Орихалк Логос — правила работы

«Конституция» проекта: только инварианты и карта «где что читать». Подробности —
в документах из таблицы, здесь их не дублируем.

## Стек и структура

- React 19 + TypeScript + Vite; Tailwind + shadcn/ui (готовые компоненты не правим —
  обёртки), Zustand, React Router (`src/App.tsx`), Zod для ответов моделей.
- Код — в `src/`: `pages/` (главная — `Index.tsx`), `components/`, `hooks/`,
  `stores/`, `agents/`, `utils/`, `types/`, `data/`.
- Рабочая зона — три панели в `pages/Index.tsx`: дерево глав, редактор, контекст.
  Zen-режим скрывает шапку и панели.

## Три запрета

1. **Второй путь записи.** Книга пишется только через `useBookStore`; схема и
   нормализация — `data/bookSchema.ts` (`normalizeLoadedBook` при чтении, архивных
   миграций нет). Срезовый слой удалён; ESLint `no-restricted-imports` не даст
   вернуть.
2. **Цифры в system-промпте.** Объёмы и расстояние до финала считает
   `utils/chapterVolume.ts`; в дефолтах их нет — они приезжают блоком
   `[ЦЕЛЕВЫЕ ОРИЕНТИРЫ]` (`promptBuilders.ts`), system статичен ради кэша.
   Плейсхолдеры `{{…}}` — только у override и своих агентов (`lint:prompts`).
3. **`console.error` как единственный след сбоя.** Ошибки — только
   `reportError(error, scope)` (`utils/errorReporter.ts`) + `utils/appError.ts`.

## Инварианты

- **Книга обязательна в промптах.** `getEffectiveAgentConfig(agentId, book)`,
  `resolveAgentSystemPrompt(config, book)`, `runReviser(book, …)`: забытая книга —
  ошибка компиляции, а не тихий дефолт (иначе теряется `systemPromptOverride`).
- **Адрес подключения и ключи — свойство устройства.** Бэкап не переносит
  `customEndpoint`/`baseUrl`; серверные ключи — только по `PROXY_AUTH_TOKEN` +
  `ALLOW_SERVER_KEYS`, `/api/*` в dev — только с этой машины (`security.ts`, `llmProxy`).
- **Тип произведения — профиль.** `data/workTypes.ts` — реестр `BookKind` (набор,
  пресеты, структура, Библия, финал); новый тип = профиль + `prompts/sets/<id>/`.
  Набор решает `promptSetId`, жанр рекомендует, хвост — `sets/shared/`.
- **Промпты и раннер — по швам.** `prompts/<builtin|meta>/<id>.ts` — файл на
  агента, `prompts/sets/<setId>/<id>.ts` — набор; слои `runner/`: `context →
  config → call → promptBuilders → stageRunner`; импорт — через индексы.
- **Стабильный префикс промпта сверху.** Порядок system → stable → volatile держат
  `PROMPT_BLOCK_ORDER`/`PROMPT_BLOCK_STABILITY`: блок в stable обнуляет кэш у всех,
  поэтому новые блоки — только volatile (`docs/prompt-rendering.md`).
- **Один сборщик этапа.** system- и user-промпт собирает
  `agents/runner/stagePrompts.ts` для API, чата и оценки стоимости;
  диспетчеризация — по `agentId`, не по `kind`. Новый агент = ветка там + контракт
  в `stageContracts.ts` (кап лора, набор блоков, маркеры).
- **Индекс сущностей — бюджет в символах** (`INDEX_CHAR_BUDGET`): закрытые линии в
  нём не живут, иначе он вытесняет текст главы.
- **Статус шага — это провенанс.** «Мир» закрыт при `isChapterActualized`, пустой
  дифф Хранителя мира — валидный успех. Анализ и ревизия — в `Chapter.stageMarks`
  (пишет только `markStageDone`): «выполнено» переживает перезагрузку.
- **Идеи в работу.** Идеи главы N — модель и автор (`Chapter.authorIdeas`) —
  живут в главе-источнике: выбор пишет `recordIdeasInWork`, в промпт идёт блок
  `[ИДЕИ В РАБОТУ (из главы N)]` (`utils/chapterIdeas.ts`), а не дописывание в
  `chapter.plan`: «План» перезаписывает план ответом модели.
- **«Мир» — последний этап.** Во встроенных пресетах он после последнего этапа,
  правящего текст (редактура и ревизия делят `kind: 'revision'`); обратный порядок
  ловит `world-before-revision`. Внешний канал решает `resolveWorldChannel`.
- **Замечания не едут в ревизию молча.** Прогон встаёт на паузе `pendingCritique`
  (выбор автора — сессия, не книга); монитор прогона — окно, полоса — свёрнуто.
- **Один факт — одно место.** Промпты — `docs/prompts/registry.md`, устройство —
  `docs/ARCHITECTURE.md`, история — `CHANGELOG.md`; сироты документов
  держит `lint:docs`. Иконки — только из реестра смыслов
  (`components/icons/semantics.ts` + `uiGlyphs.ts`), прямой `lucide-react` и повтор
  глифа в файле держит `lint:icons`.
- **Новый ключ хранения = два решения:** реестр (`KEEP_AS_IS_KEYS` /
  `STORAGE_INTERNAL_KEYS` в `utils/storageKeys.ts`) и бэкап (`collectBackupKeys()` /
  `NEVER_BACKUP`). Стражи: `storageKeysCoverage`, `backupCompleteness`.
- **Версия дефолтных промптов.** Правите текст — бампните `DEFAULT_PROMPTS_VERSION`
  (отпечаток `promptFingerprint.baseline.json` пересчитается сам, заранее —
  `prompts:hash`). Без бампа падает `promptVersion.test.ts`.
- **Сущности Библии.** `description` — сводка ≤300 симв., инварианты — в
  `canonFacts` (с дедупом), лор — в `details`, правки — через `utils/entityFields.ts`.
- **Перечни — по реестрам.** Название главы — только `utils/chapterTitle.ts`
  (`normalizeChapterTitle`); жанры — `data/genreAliases.ts` (`canonicalizeGenre`),
  приёмы — `canonicalizeTechniques`: технику нельзя переименовать в жанр.
- **Манера — пресет, а не каталог.** Справочника авторов нет: у книги одна манера,
  снимок `styleProfile` в `selectedAuthors`; подключение — `useMannerSelection` →
  `applyPresetToBookStyle`. Встроенное (пресеты жанров, пайплайны) только читается: правка = копия (`addPreset`/`duplicatePipeline`), отказ стора — тост.
- **Канал выбирает пользователь, вход спрашивает шов.** Никто не ходит в API «по
  умолчанию»: этап — `resolveStageChannel`, служебный — `resolveMetaChannel` (чат —
  тот же билдер), дефолт — в настройках (`channelCoverage`); `external` не вызывает
  API, агент вне пайплайна идёт `adhoc:<id>`. Сессию читает только `utils/launchChannel`.
- **Объём и финал — по основной линии.** «Написано» — главы с текстом
  (`countWrittenChapters`, `isMainlineChapter`), расстояние до финала —
  `utils/finaleControl.ts`, размер прогона ≠ цель книги (`resolveRunPlan`).
- **Номер главы — проекция графа, не идентичность.** Порядок чтения считает
  `utils/narrativeGraph.ts` (`projectNumbersFor`), вариант — `Chapter.branchId`;
  варианты не двигают финал, «написано глав» и выгрузку (только `includeVariants`).
- **Паспорт главы и правка — по факту текста.** Название, итог и идеи собирает
  `chapterMeta` (`chapterMetaRun.ts`); ревизор отвечает патчами `{ find, replace }`
  для `utils/patchApplier.ts`, при промахе якоря глава переписывается целиком.
- **Режим интерфейса — привычка устройства.** Дефолт `simple` (`utils/uiMode.ts`,
  ключ `uiMode`); экспертные элементы помечает реестр (`expertOnly` +
  `ExpertOnly`), а не проверка режима по месту.
- **Ошибки в слоях** (`utils/dialogGuard.ts`): диалог — инлайн, фон — тост,
  дублировать нельзя (`silent: true`); слои header 40 → диалоги 50 → API 60.
- **Один запуск этапа.** Чипс **текущего** этапа и есть главная кнопка
  (`data-testid="action-bar-primary"`); туда же `Cmd/Ctrl+Enter` и канал («Чат» —
  внешний чат это канал, а не пункт меню). Остальные чипсы — навигация
  (`usePipelineView`): второй вход = второй способ потратить токены; канал — сессия.
- **Верхняя строка рабочей зоны** — 48px (`WORKSPACE_TOP_ROW = 'h-12'`) над всеми колонками,
  во всю ширину окна; у главного действия одна иконка, иконка без текста несёт `aria-label`.
- **Слот панели, а не ширина.** Колонка/выдвижная/ничего — только
  `hooks/useSidePanelMode.ts` (плотность + media query); проверок ширины — нет.
- **Правая область — значки разделов.** Порядок и видимость — `data/contextSections.ts`,
  счётчики — `useContextBadges`; полоса — вход, значок сворачивает раздел; Библии нет.
- **Версия — на каждое изменение: патч-бамп + запись в журнал.** Любая правка кода,
  данных или документации: `APP_RELEASES` (`data/appReleases.ts`) и та же версия в
  `package.json` (два места; `CHANGELOG.md` собирается из `APP_RELEASES`); дата — не
  позже сегодняшней (`appReleases.test.ts`), 95–98 «без бампа» — долг.
- **Версия, единицы, пороги.** `data/appReleases.ts`, `utils/bytes.ts`, `utils/issueRelevance.ts`.
- **Бренд.** Имя, слоган, префикс — `utils/brand.ts`; знак — inline SVG и **один**
  (`components/brand/chosenMark.ts` → `BrandMark.tsx`): кольцо вращается, «Л» —
  никогда; вкладка — `utils/brandFavicon.ts`, снимки — `pnpm run brand:svg`.
- **Контекст — бюджет, а не свалка.** Файл целиком не читают «чтобы понять»: граф
  (`ctx:graph`) показывает цену чтения, срез (`ctx:slice`) даёт центр задачи,
  вызывающих и сигнатуры. `report:analytics` — ручная аналитика, не контекст
  модели.
- **Минимальное решение.** План — 3–5 пунктов, без паттернов «на всякий случай» и
  без второго входа в то же действие; отладка — срез по кадру стектрейса, а не
  дамп (`docs/PROCESS.md`).
- **Дорогой файл читают срезом, а не целиком.** Строки говорят о размере,
  символы — о цене; стоимость контекста показывают `ctx:graph` и `ctx:slice`.
- **Лицензия и уведомления.** Apache-2.0 — единственная лицензия (`LICENSE`,
  `NOTICE`, `package.json`); вклад — под ней же (§5), соглашения о вкладе нет;
  зависимость — в `THIRD_PARTY_NOTICES.md` (`lint:license`).
- **Обновления — два канала, один модуль** (`utils/updates/`): `web` (service
  worker) и `github`; ошибка — инлайн. Ключ `updates` — устройство, вне бэкапа.

## Вопрос → файл

| Вопрос | Файл |
|---|---|
| Как устроено приложение? | `docs/ARCHITECTURE.md` |
| Какой промпт у агента, где менять? | `docs/prompts/registry.md` |
| Как коммитить, что делать при падении? | `docs/PROCESS.md` |
| Как писать тесты, что запрещено? | `docs/TESTING.md` |
| Цвета, кегли, радиусы, шапки | `docs/DESIGN_SYSTEM.md` |
| Коды ошибок и слои показа | `docs/ERRORS.md` |
| Хранение, ключи, миграции | `docs/STORAGE.md` |
| Промпт-мастерская: шаблоны и deep-link | `docs/PROMPT_WORKSHOP_AUDIT.md` |
| Жанры и приёмы | `docs/genre-system.md` |
| Рендеринг промптов и переменные | `docs/prompt-rendering.md` |
| Безопасность ключей API | `docs/SECURITY_AUDIT.md` |
| Установка и локальный запуск | `docs/RELEASES.md`, `docs/LAUNCHER.md` |

## Команды

- `pnpm run dev` — разработка, `pnpm run build` — продакшн-сборка (менеджер один — pnpm).
- `launcher/orichalc.cmd`/`.sh` — локальный запуск собранной версии: 32103, резерв 32123.
- `pnpm run verify` — «всё ли цело»: типы, eslint, стражи, unit; точечно —
  `lint:docs`, `lint:prompts`, `lint:design`, `lint:chrome`, `lint:icons`, `lint:tests`, `lint:license`,
  `lint:repo-links` (один адрес репозитория), `lint:lock` (один лок).
- `ctx:graph` — граф зависимостей `src/` и стоимость контекста; `ctx:slice <узел> --hops=1` —
  срез по задаче (бюджет в символах, усечение называется).
- `report:health` — строки, стоимость контекста и размеры доков; `report:analytics` — весь исходник одним markdown в `.analytics/`.
- e2e — панель Tests (Playwright, `e2e-tests/*.spec.ts`).

## Язык

Интерфейс, комментарии и документация — по-русски. Тексты ошибок — из
`src/data/errorMessages.ts`, без «упс» и без англицизмов в UI.
