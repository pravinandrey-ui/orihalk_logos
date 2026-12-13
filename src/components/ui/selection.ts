/**
 * Единственный источник классов **выбора** (строки, карточки, чипы).
 *
 * Доктрина (см. `docs/DESIGN_SYSTEM.md` §4): выбранный элемент — это нейтральная
 * поверхность `bg-muted` плюс акцент, а не фиолетовая заливка. Поэтому здесь нет
 * ни `bg-primary/5`, ни сплошного `bg-primary`: `primary` на экране принадлежит
 * действию (CTA) и статусу этапа, но не фону списка. Поверхности берутся из
 * семантических токенов (`bg-card`/`bg-muted`), чтобы в «Глубине» не проступали
 * светлые `zinc-200`/`bg-white` сквозь zinc-мост темы.
 *
 *  - строка списка (Агенты, Пайплайны, Библиотека, дерево глав) — акцентная
 *    полоса 4px слева, чтобы выбор читался без изменения ширины текста по
 *    вертикали;
 *  - карточка в сетке — лёгкая рамка `primary/30`: `border-l-4` в плотной сетке
 *    сдвигал бы содержимое на 3px;
 *  - чип-переключатель — та же нейтральная поверхность с акцентной рамкой.
 *
 * `className` компонента дополняет эти классы; цвета выбора на месте не
 * переописываются — иначе доктрина снова расползётся по экранам.
 */
export const SELECTABLE_ROW = 'rounded-xl border transition-colors';

/**
 * Поверхности состояний — единственный источник hover- и выбранного фона.
 *
 * `HOVER_SURFACE` — то, что происходит при наведении **везде**: строки, иконки,
 * вкладки, чипсы. `SELECTED_SURFACE` — нейтральная поверхность выбранного
 * элемента (акцент добавляет владелец состояния: полосу или рамку).
 */
export const HOVER_SURFACE =
  'hover:bg-zinc-100/70 dark:hover:bg-zinc-800/60';

/**
 * Выбранная поверхность — семантический `bg-muted`, то есть та же нейтральная
 * подложка во всех трёх темах: light, dark и «Глубина». Прежний `bg-zinc-50`
 * в «Глубине» превращался в почти белый (`--color-zinc-50` моста равен
 * `--foreground`), и выбранная строка светилась дырой на тёмном фоне.
 *
 * Контраст с карточкой в тёмной теме (~17% против 13% светлоты) заметен, а
 * главным сигналом остаётся акцентная полоса слева у владельца состояния.
 */
export const SELECTED_SURFACE = 'bg-muted';

/**
 * Единый focus-ring контролов (глобальный `:focus-visible` — та же пара).
 *
 * Отступ был **без** варианта (`ring-offset-1`): Tailwind рисует
 * `--tw-ring-offset-shadow` всегда, даже вне фокуса, и цветом по умолчанию
 * служит белый. На тёмной подложке выбранной главы это давало сплошную белую
 * рамку 1px. Теперь и ширина, и цвет отступа включаются только в фокусе, а цвет
 * берётся из `--background`, как у остальных контролов.
 */
export const focusRingClass =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background';

/**
 * Фокус **по внутреннему контуру** — для полей у кромки прокручиваемой области.
 *
 * Внешний ring с `ring-offset` рисуется снаружи рамки, и в скролл-контейнере его
 * срезает `overflow`: у поля ответа в мастере импорта, у диалога внешнего
 * промпта и у assist адаптера синяя обводка выглядела обрезанной по краям.
 * `ring-inset` рисует её внутри рамки — обводка целиком видна независимо от
 * того, что вокруг.
 */
export const focusRingInsetClass =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';

/**
 * Активная иконка-кнопка (шапка, нижние вкладки, рейлы панелей).
 *
 * Активное состояние — **не** `primary`-заливка: это язык действия и статуса
 * этапа. Здесь насыщенный текст плюс нейтральная подложка, поэтому иконка
 * читается активной, но не спорит с главной кнопкой.
 */
export const iconActiveClass = (active: boolean): string =>
  [
    'transition-colors',
    focusRingClass,
    active
      ? 'bg-zinc-100/70 text-zinc-900 dark:bg-zinc-800/60 dark:text-zinc-100'
      : `text-muted-foreground hover:text-zinc-900 dark:text-muted-foreground dark:hover:text-zinc-100 ${HOVER_SURFACE}`,
  ].join(' ');

/**
 * Строка навигации (дерево глав, списки агентов и пайплайнов, вкладки панели).
 *
 * Отличие от `selectableRowClass` — нет карточной тени: это плотный список, где
 * выбранная строка отделяется акцентной полосой 4px. Полоса есть у обоих
 * состояний (`border-l-transparent` в покое), поэтому текст не сдвигается при
 * выборе. Остальные стороны берут семантический `border-border`: в «Глубине»
 * zinc-мост красит `zinc-200` цветом текста, и любая непокрытая row получала
 * бы светлую рамку, если consumer добавит `border`.
 */
export const navRowClass = (selected: boolean): string =>
  [
    'flex w-full items-center gap-2 rounded-xl border-border border-l-4 px-2 py-1.5 text-left transition-colors',
    focusRingClass,
    selected
      ? 'border-l-primary bg-muted text-zinc-900 shadow-sm dark:border-l-primary dark:text-zinc-100'
      : `border-l-transparent text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 ${HOVER_SURFACE}`,
  ].join(' ');

/**
 * Границы строк — семантический `border-border`, а не `zinc-200`: в тёмной
 * «Глубине» zinc-мост красит `zinc-200` цветом текста, и любая непокрытая
 * переопределением строка получала бы светлую рамку. `--border` в обеих тёмных
 * темах — тёмный hairline, в светлой совпадает с прежним zinc-200.
 */
export const selectableRowClass = (selected: boolean): string =>
  selected
    ? 'border-border border-l-4 border-l-primary bg-muted shadow-sm dark:border-l-primary'
    : 'border-border bg-card shadow-sm hover:bg-muted dark:hover:bg-zinc-800';

/**
 * Строка каталога, у которой панель описания следует за фокусом.
 *
 * Фокус и выбор — **один язык** (нейтральная поверхность + акцентная полоса
 * слева): в каталоге фокус и есть «что я сейчас читаю», а в режиме выбора к нему
 * добавляется чекбокс. Полоса есть в обоих состояниях (`border-l-transparent` в
 * покое), поэтому при наведении строка не сдвигается.
 */
export const catalogRowClass = (focused: boolean, selected: boolean): string =>
  [
    // Поверхность и границы строк — семантические: в «Глубине» zinc-мост
    // красит `zinc-200` цветом текста, и строка получала светлую рамку.
    'border-border border-l-4 bg-card',
    focused
      ? 'border-l-primary bg-muted dark:border-l-primary'
      : selected
        ? `border-l-primary ${SELECTED_SURFACE} dark:border-l-primary`
        : `border-l-transparent ${HOVER_SURFACE}`,
  ].join(' ');

export const selectableCardClass = (selected: boolean): string =>
  selected
    ? 'border-primary/30 bg-muted shadow-sm dark:border-primary/40'
    : 'border-border bg-card hover:border-primary/30 hover:shadow-sm';

export const selectableChipClass = (selected: boolean): string =>
  selected
    ? 'border-primary/40 bg-muted font-medium text-zinc-900 dark:text-zinc-100'
    : 'border-border bg-card text-zinc-600 hover:border-primary/40 hover:bg-muted hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100';

/**
 * Активный **сегмент** полосы (табы, режимы, под-вкладки): заливка `primary/10`
 * и акцентный текст.
 *
 * Это единственное исключение из «нейтральной поверхности выбора»: сегмент —
 * не строка списка, а состояние переключателя, и ему нужен один заметный сигнал
 * на всю полосу. Сплошной `bg-primary` остаётся у действия (CTA), поэтому здесь
 * только полупрозрачная подложка — текст на ней читается.
 */
export const SEGMENT_ACTIVE_CLASS =
  'bg-primary/10 font-semibold text-primary dark:bg-primary/15 dark:text-primary';

/**
 * Значок полосы разделов (правая область): активное состояние — нейтральная
 * поверхность плюс акцентная рамка, а не сплошная заливка `primary`.
 *
 * Сплошной `primary` на значке спорил с главной кнопкой строки действий и в
 * тёмной теме давал белый текст на светло-сиреневом фоне (`--primary` там
 * 65% светлоты). Рамка есть у обоих состояний — у покоящегося она прозрачная
 * (`RAIL_IDLE_BORDER` той же толщины), поэтому при выборе значок не сдвигается.
 */
export const RAIL_SELECTED_CLASS =
  'border border-primary/40 bg-zinc-50 text-primary shadow-sm dark:border-primary/50 dark:bg-zinc-700/60';

/** Рамка покоящегося значка: та же толщина, что у выбранного. */
export const RAIL_IDLE_BORDER = 'border border-transparent';

/**
 * Полный класс чипа-переключателя: базовая геометрия + состояние выбора.
 *
 * Один хелпер на все чипы с выбором (жанры, контент-предупреждения, фильтры
 * Библиотеки) — иначе выбранный жанр красится заливкой `primary/10`, а
 * предупреждение рядом — нейтральной поверхностью с акцентной рамкой, и два
 * одинаковых по смыслу элемента выглядят по-разному.
 *
 * Рамка выбранного состояния — акцентная (`primary/40`), поверхность остаётся
 * нейтральной: `primary` в интерфейсе принадлежит действию, но не фону выбора.
 */
export const chipClass = (selected: boolean): string =>
  [
    // Геометрия без отступов: чипы с иконками («жанр», «обогатить») задают
    // паддинги сами, иначе их правый отступ спорил бы с базовым.
    'inline-flex items-center gap-1 rounded-xl border text-2xs transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    selected
      ? 'border-primary/40 bg-muted font-medium text-zinc-900 dark:text-zinc-100'
      : 'border-border bg-card text-zinc-600 hover:border-primary/40 hover:bg-muted hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100',
  ].join(' ');

