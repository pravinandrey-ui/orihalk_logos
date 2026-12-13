/**
 * Подписи наборов глав импорта — единственное место, где «пачка» превращается в
 * человеческий текст.
 *
 * Внутренние имена (`ImportWindow`, `windows`, `planImportWindows`) остаются
 * именами планировщика: переименовывать их значило бы править математику ради
 * слова. А вот в интерфейсе автор видит **набор** глав (а набор из одной главы —
 * просто «Глава 12»), поэтому все строки собираются здесь, а не в компонентах:
 * иначе список, панель и футер называют одно и то же по-разному.
 */
import type { ImportWindow } from '../../types/bookImport';

/**
 * Служебный набор «Паспорт книги»: название, жанр и синопсис.
 *
 * Набор **синтетический** — его нет в `state.windows`, иначе планировщик пачек,
 * оценка стоимости и провенанс посчитали бы его главой. В шаге «Анализ» он
 * стоит первой строкой списка, а `-1` — его адрес в `activeWindow`.
 */
export const META_WINDOW = -1;

/** Название системного набора в списке. */
export const META_WINDOW_LABEL = 'Паспорт книги';

/** Описание системного набора: почему он последний и почему обязателен. */
export const META_WINDOW_DESCRIPTION =
  'Название, жанр и синопсис — служебный набор: книга без них не собирается. Разбирается последним, после наборов глав';

/** Заголовок панели, когда открыт «Паспорт книги». */
export const META_WINDOW_PANEL_TITLE = 'Паспорт книги — название, жанр, синопсис';

/** Статус строки, пока наборы глав не разобраны. */
export const META_WINDOW_WAITING_LABEL = 'ждёт разбора глав';

/** Подпись «почему поле ответа закрыто»: числа, а не общее «рано». */
export function metaWindowBlockedLabel(done: number, total: number): string {
  return `Разберите сначала наборы глав: ${done} из ${total}`;
}

/** Число с правильным словом: 1 набор, 2 набора, 5 наборов. */
function plural(count: number, one: string, few: string, many: string): string {
  const mod100 = count % 100;
  const mod10 = count % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

/**
 * Диапазон глав словами: «глава 12», «главы 6–9», «главы 6, 8».
 *
 * Сплошной диапазон печатается через тире, а разрывы — через запятую: «главы
 * 6–9» читается как один набор, «главы 6, 8» честно показывает пропуск.
 */
export function chaptersRangeLabel(chapterNumbers: number[]): string {
  const numbers = [...chapterNumbers].sort((a, b) => a - b);
  if (numbers.length === 0) return 'главы без номера';
  if (numbers.length === 1) return `глава ${numbers[0]}`;
  return `главы ${rangeText(numbers)}`;
}

/** Только номера: «6–9» для сплошного диапазона, «6, 8» для разрывов. */
function rangeText(numbers: number[]): string {
  const contiguous = numbers.every(
    (number, index) => index === 0 || number === numbers[index - 1] + 1
  );
  return contiguous ? `${numbers[0]}–${numbers[numbers.length - 1]}` : numbers.join(', ');
}

/** Набор из одной главы называется главой — без слова «набор». */
function isSingleChapter(window: ImportWindow): boolean {
  return window.chapterNumbers.length === 1;
}

/** Заголовок строки списка: «Набор 2 · главы 6–9» или «Глава 12». */
export function windowLabel(window: ImportWindow): string {
  if (isSingleChapter(window)) return `Глава ${window.chapterNumbers[0]}`;
  return `Набор ${window.index + 1} · ${chaptersRangeLabel(window.chapterNumbers)}`;
}

/** Заголовок свёрнутого промпта: «Промпт набора глав 6–9» / «Промпт главы 12». */
export function windowPromptLabel(window: ImportWindow): string {
  if (isSingleChapter(window)) return `Промпт главы ${window.chapterNumbers[0]}`;
  return `Промпт набора глав ${rangeText([...window.chapterNumbers].sort((a, b) => a - b))}`;
}

/** Ожидание ответа: «Ждём ответ по главам 6–9» / «Ждём ответ по главе 12». */
export function windowWaitingLabel(window: ImportWindow): string {
  const range = chaptersRangeLabel(window.chapterNumbers);
  return `Ждём ответ по ${range.replace(/^глава /, 'главе ').replace(/^главы /, 'главам ')}`;
}

/**
 * Счётчик футера: «разобрано 1 из 4 наборов».
 *
 * «Разобрано» — принятые результаты; пропущенный набор тоже считается
 * разобранным (иначе мастер выглядел бы незаконченным после честного пропуска).
 */
export function windowsProgressLabel(done: number, total: number): string {
  const word = plural(total, 'набора', 'наборов', 'наборов');
  return `разобрано ${done} из ${total} ${word}`;
}

/** Счётчик замечаний: «1 замечание», «2 замечания», «5 замечаний». */
export function issuesCountLabel(count: number): string {
  return `${count} ${plural(count, 'замечание', 'замечания', 'замечаний')}`;
}
