/**
 * Русская плюрализация: выбор формы существительного по числу.
 *
 * Правила (по последним двум цифрам):
 *  - 11–14 → третья форма («слов», «глав»);
 *  - 1 (но не 11) → первая форма («слово», «глава»);
 *  - 2–4 (но не 12–14) → вторая форма («слова», «главы»);
 *  - остальное → третья форма.
 *
 * Единая точка истины для всех счётчиков UI: `pluralize(n, ['слово', 'слова', 'слов'])`.
 * Семантические обёртки ниже держат формы одной сущности в одном месте — подпись
 * «5 слов» не должна собираться заново в каждом компоненте.
 */
export function pluralize(n: number, forms: [string, string, string]): string {
  const abs = Math.abs(Math.trunc(Number.isFinite(n) ? n : 0)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

/** Число вместе с согласованной формой: `5 слов`, `1 глава`, `2 главы`. */
export function countLabel(n: number, forms: [string, string, string]): string {
  return `${n} ${pluralize(n, forms)}`;
}

/**
 * Счётчик у капа: `200+` вместо «200», когда список обрезан.
 *
 * Журнал и лог вызовов держат в памяти фиксированное число записей. Показывать
 * ровно `200` — значит врать: автор решит, что событий больше не было. Одна
 * функция на все обрезаемые счётчики, а не `+` в каждом компоненте.
 */
export function formatCount(n: number, limit: number): string {
  return n >= limit ? `${limit}+` : String(n);
}

/**
 * Родительный падеж после предлогов «до», «из», «с»: «до 1 главы», «из 5 глав».
 *
 * Здесь форм всего две: при числе, оканчивающемся на 1 (кроме 11), — родительный
 * единственного («главы»), иначе родительный множественного («глав»). Поэтому
 * `pluralize` с тремя формами не подходит: «до 2 главы» — ошибка.
 */
export function chaptersGenitive(n: number): string {
  const abs = Math.abs(Math.trunc(Number.isFinite(n) ? n : 0)) % 100;
  return abs % 10 === 1 && abs !== 11 ? 'главы' : 'глав';
}

// ── Семантические подписи: одна сущность — одно место с формами ─────────────

/** «1 глава», «2 главы», «5 глав». */
export function chaptersLabel(n: number): string {
  return countLabel(n, ['глава', 'главы', 'глав']);
}

/** «1 слово», «2 слова», «5 слов». */
export function wordsLabel(n: number): string {
  return countLabel(n, ['слово', 'слова', 'слов']);
}

/** «1 идея», «2 идеи», «5 идей». */
export function ideasLabel(n: number): string {
  return countLabel(n, ['идея', 'идеи', 'идей']);
}

/** «1 замечание», «2 замечания», «5 замечаний». */
export function notesLabel(n: number): string {
  return countLabel(n, ['замечание', 'замечания', 'замечаний']);
}

/** «1 версия», «2 версии», «5 версий». */
export function versionsLabel(n: number): string {
  return countLabel(n, ['версия', 'версии', 'версий']);
}

/** «1 релиз», «2 релиза», «5 релизов». */
export function releasesLabel(n: number): string {
  return countLabel(n, ['релиз', 'релиза', 'релизов']);
}

/** «1 символ», «2 символа», «5 символов». */
export function symbolsLabel(n: number): string {
  return countLabel(n, ['символ', 'символа', 'символов']);
}

/** Изменения мира: «1 изменение мира», «3 изменения мира», «5 изменений мира». */
export function changesLabel(n: number): string {
  return countLabel(n, ['изменение мира', 'изменения мира', 'изменений мира']);
}

/** «1 ориентир», «2 ориентира», «5 ориентиров». */
export function orientsLabel(n: number): string {
  return countLabel(n, ['ориентир', 'ориентира', 'ориентиров']);
}

/** «1 основная арка», «2 основные арки», «5 основных арок». */
export function mainArcsLabel(n: number): string {
  return countLabel(n, ['основная арка', 'основные арки', 'основных арок']);
}
