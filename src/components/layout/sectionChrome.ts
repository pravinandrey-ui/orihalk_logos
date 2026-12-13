/**
 * Геометрия разделов («Библия», «Аналитика», «Детали», «Книги», «Настройки»).
 *
 * Разделы читаются одним языком: **один** контейнер, **одна** карточка шапки,
 * **один** заголовок, **один** ритм. Раньше «Библия» жила в `max-w-7xl` и с
 * `<h2>`, «Книги» — с `text-2xl font-black` без карточки, «Настройки» — с
 * `space-y-5`, остальные — с `space-y-6`: четыре варианта одной роли.
 *
 * Токены — пара к `workspaceChrome.ts`: рабочая зона отвечает за служебные
 * строки, этот модуль — за страницы-разделы. Страж литералов
 * (`scripts/check-chrome-tokens.mjs`) держит ширина/высоту в одном месте.
 */

/** Внешний контейнер раздела: один ярус ширины и один отступ. */
export const SECTION_CONTAINER = 'mx-auto w-full max-w-6xl p-4 sm:p-6';

/** Вертикальный ритм разделов — 20px между блоками. */
export const SECTION_STACK = 'space-y-5';

/** Карточка шапки раздела: плоская поверхность, тень первого уровня. */
export const SECTION_CARD =
  'flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:flex-row sm:items-center';

/** Акцентный квадрат под пиктограммой раздела (не сплошная заливка `primary`). */
export const SECTION_ICON = 'rounded-2xl bg-primary/10 p-3 text-primary dark:bg-primary/15';

/** Заголовок раздела: `text-xl font-bold` — один кегль на все пять разделов. */
export const SECTION_TITLE = 'truncate text-xl font-bold text-zinc-900 dark:text-zinc-100';

/** Строка пояснения под заголовком. */
export const SECTION_HINT = 'text-xs text-muted-foreground';

/** Слот действий шапки: справа на широком экране, под заголовком на узком. */
export const SECTION_ACTIONS = 'flex shrink-0 flex-wrap items-center gap-2 sm:ml-auto';

/**
 * Шапка под-вкладки «Деталей»: одна геометрия на «Пайплайны», «Промпт-мастерскую»
 * и «Библиотеку». Рамку и тень шапка не несёт — их носят карточки контента;
 * кегль и отступы больше не задаются по месту (`p-4` / `text-sm`).
 */
export const SUB_TAB_CARD = 'flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between';
