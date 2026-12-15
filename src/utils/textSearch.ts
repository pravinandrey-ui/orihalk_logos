/**
 * Поиск совпадений в тексте — чистые функции, один код на все входы.
 *
 * Тем же кодом пользуются поиск по главе в редакторе (`EditorSearchBar`),
 * поиск и замена (`replaceAll`) и поиск по тексту в мастере импорта: три копии
 * «где подсветить» разошлись бы на первой же правке правил.
 *
 * Возвращаются **диапазоны** `[start, end)` в исходной строке — их рисует слой
 * подсветки, и он не пересчитывает позиции сам. Поиск регистронезависимый по
 * умолчанию; пустой запрос — пустой результат (а не «все символы»).
 */

import { stripEditorMarkup } from './editorMarkup';

export interface TextMatch {
  start: number;
  end: number;
}

interface TextSearchOptions {
  caseSensitive?: boolean;
}

/** Экранирование запроса: ищем как текст, а не как регулярное выражение. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Запрос для поиска в WYSIWYG: снимает маркеры разметки.
 *
 * В режиме `rich` подсветка ищет по DOM, где символов `**` не существует вовсе,
 * — запрос `**слово**` считался по разметке, а подсвечивался по «чистому»
 * тексту, и счётчик с подсветкой расходились. Снятие маркеров — тем же кодом,
 * что у счётчиков объёма: двух правил «что такое разметка» быть не должно.
 */
export function normalizeSearchProbe(query: string): string {
  return stripEditorMarkup(query).trim();
}

/**
 * Все совпадения запроса, слева направо и без наложений.
 *
 * Смещения считаются по исходной строке (`String.indexOf`), а не по приведённой
 * к нижнему регистру копии: в русском регистр меняет длину редко, но в общем
 * случае это другой массив символов, и позиции разъехались бы.
 */
export function findMatches(
  text: string,
  query: string,
  options: TextSearchOptions = {}
): TextMatch[] {
  if (!text || !query) return [];
  const flags = options.caseSensitive ? 'g' : 'gi';
  const pattern = new RegExp(escapeRegExp(query), flags);
  const result: TextMatch[] = [];
  let match = pattern.exec(text);
  while (match) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    result.push({ start: match.index, end: match.index + match[0].length });
    match = pattern.exec(text);
  }
  return result;
}

/** Нарезка строки на подсвечиваемые и обычные куски (для слоя подсветки). */
export interface TextSegment {
  text: string;
  match: boolean;
  /** Номер совпадения по порядку — им же подсвечивается активное. */
  matchIndex?: number;
}

export function splitByMatches(text: string, matches: TextMatch[]): TextSegment[] {
  if (matches.length === 0) return text ? [{ text, match: false }] : [];
  const segments: TextSegment[] = [];
  let cursor = 0;
  matches.forEach((match, index) => {
    if (match.start > cursor) segments.push({ text: text.slice(cursor, match.start), match: false });
    segments.push({ text: text.slice(match.start, match.end), match: true, matchIndex: index });
    cursor = match.end;
  });
  if (cursor < text.length) segments.push({ text: text.slice(cursor), match: false });
  return segments;
}

/** Подпись счётчика: «3 из 12»; без совпадений — «нет совпадений». */
export function matchLabel(current: number, total: number): string {
  if (total <= 0) return 'нет совпадений';
  const safe = Math.min(Math.max(current, 1), total);
  return `${safe} из ${total}`;
}

/**
 * Структурные маркеры редактора: иллюстрация, системный блок и сноска. Поиск в
 * WYSIWYG идёт по исходной разметке, поэтому запрос «img» или «1» находил бы
 * текст внутри маркера и замена ломала бы `![[img:…]]` / `[^1]`.
 */
const STRUCTURAL_TOKEN_RE = /!\[\[[^\]]*\]\]|\[\[[^\]]*\]\]|\[\^\d+\]/g;

/**
 * Убрать совпадения, пересекающиеся со структурными маркерами.
 *
 * Маркеры регуляркой идут слева направо и не перекрываются, поэтому для
 * каждого совпадения достаточно двоичного поиска первого маркера, у которого
 * `end > match.start`. Раньше был вложенный `some` по всем маркерам: на главе с
 * сотнями сносок/иллюстраций и тысячью совпадений это давало квадратичный
 * проход (`O(matches × markers)`).
 */
export function excludeStructuralMatches(text: string, matches: TextMatch[]): TextMatch[] {
  if (matches.length === 0) return matches;
  const ranges: TextMatch[] = [];
  for (const token of text.matchAll(STRUCTURAL_TOKEN_RE)) {
    const start = token.index ?? 0;
    ranges.push({ start, end: start + token[0].length });
  }
  if (ranges.length === 0) return matches;
  return matches.filter(match => {
    let low = 0;
    let high = ranges.length - 1;
    let candidate = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (ranges[middle].end > match.start) {
        candidate = middle;
        high = middle - 1;
      } else {
        low = middle + 1;
      }
    }
    return candidate < 0 || match.end <= ranges[candidate].start;
  });
}

/** Замена набора уже найденных (и отфильтрованных) совпадений. */
export function replaceMatches(
  text: string,
  matches: TextMatch[],
  replacement: string
): { text: string; count: number } {
  if (matches.length === 0) return { text, count: 0 };
  let result = '';
  let cursor = 0;
  for (const match of matches) {
    result += text.slice(cursor, match.start) + replacement;
    cursor = match.end;
  }
  result += text.slice(cursor);
  return { text: result, count: matches.length };
}

/**
 * Замена всех совпадений. Возвращает новый текст и число замен — вызывающий сам
 * решает, писать ли его в книгу и что сказать автору.
 */
export function replaceAll(
  text: string,
  query: string,
  replacement: string,
  options: TextSearchOptions = {}
): { text: string; count: number } {
  return replaceMatches(text, findMatches(text, query, options), replacement);
}

/**
 * Замена одного совпадения по его порядковому номеру: «Заменить» в панели.
 * Возвращает исходный текст, если номер вне диапазона.
 */
export function replaceMatch(
  text: string,
  matches: TextMatch[],
  index: number,
  replacement: string
): { text: string; match: TextMatch | null } {
  const target = matches[index];
  if (!target) return { text, match: null };
  return {
    text: text.slice(0, target.start) + replacement + text.slice(target.end),
    match: target,
  };
}
