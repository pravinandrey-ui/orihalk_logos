import {
  INLINE_ORDER,
  SCENE_BREAK,
  findInlineClose,
  isQuoteLine,
  isSceneBreakLine,
} from './editorMarkupCore';
import { parseImageMarker } from './editorMarkupImages';
import { insertSceneBreak } from './editorMarkupEdit';
import { parseFootnoteLine, splitFootnotesAt } from './footnotes';

/**
 * Сцены внутри главы — структурные сегменты вокруг канонической строки-разрыва
 * `* * *`. Отдельной копии текста нет: единственный источник — `Chapter.content`,
 * поэтому сцены переживают историю, бэкап, экспорт и откат версий.
 */
export interface SceneSegment {
  /** Порядковый номер сцены с нуля. */
  index: number;
  /** Начало текста сцены в `content` (включительно). */
  start: number;
  /** Конец текста сцены (не включая). */
  end: number;
  /** Сырой текст сцены вместе с окружающими переводами строк. */
  text: string;
  /** Разрыв сцены после этой сцены: диапазон строки-разделителя и её `\n`. */
  breakAfter?: { start: number; end: number };
}

/** Разбивает содержание главы на сцены по отдельным строкам-разрывам. */
export function splitSceneSegments(content: string): SceneSegment[] {
  const source = content ?? '';
  const breaks: Array<{ start: number; end: number }> = [];
  let pos = 0;
  while (pos < source.length) {
    const nl = source.indexOf('\n', pos);
    const lineEnd = nl === -1 ? source.length : nl;
    const line = source.slice(pos, lineEnd).replace(/\r$/, '');
    if (isSceneBreakLine(line.trim())) {
      breaks.push({ start: pos, end: nl === -1 ? source.length : nl + 1 });
    }
    if (nl === -1) break;
    pos = nl + 1;
  }

  if (breaks.length === 0) {
    return [{ index: 0, start: 0, end: source.length, text: source }];
  }

  const segments: SceneSegment[] = [];
  let cursor = 0;
  breaks.forEach((brk, index) => {
    segments.push({
      index,
      start: cursor,
      end: brk.start,
      text: source.slice(cursor, brk.start),
      breakAfter: { ...brk },
    });
    cursor = brk.end;
  });
  segments.push({
    index: breaks.length,
    start: cursor,
    end: source.length,
    text: source.slice(cursor),
  });
  return segments;
}

/** Число сцен в главе: пустая глава — одна сцена, каждый разрыв добавляет ещё одну. */
export function sceneCount(content: string): number {
  return splitSceneSegments(content).length;
}

/**
 * Тексты сцен по порядку: канонический разрыв не считается частью сцены,
 * пустые сегменты (например, после завершающего `* * *`) не создают лишнюю сцену.
 */
export function sceneTexts(content: string): string[] {
  return splitSceneSegments(content)
    .map(segment => (segment.text ?? '').trim())
    .filter(Boolean);
}

/** Собрать текст главы из текстов сцен через канонический разделитель. */
export function joinSceneTexts(texts: string[]): string {
  return texts.join('\n\n* * *\n\n');
}

/** Короткая подпись сцены для навигатора: первая непустая строка без разметки. */
export function scenePreview(segment: SceneSegment, maxChars = 56): string {
  const first = segment.text
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean);
  if (!first) return `Сцена ${segment.index + 1}: пусто`;
  const clean = first.replace(/[*_`>#]/g, '').replace(/\s+/g, ' ').trim();
  return clean.length > maxChars ? `${clean.slice(0, maxChars - 1)}…` : clean;
}

/**
 * Выделение, пришедшее из редактора.
 *
 * В режиме разметки известны точные смещения в исходнике; в WYSIWYG — только
 * номер вхождения в видимом тексте (разметка вокруг выделения скрыта). Строка
 * без диапазона допустима для старых вызовов, но при неоднозначности
 * отклоняется: резать по первому совпадению нельзя.
 */
export interface TextSelection {
  text: string;
  /** Абсолютные смещения в `Chapter.content` (режим разметки). */
  start?: number;
  end?: number;
  /** Номер вхождения в видимом тексте с нуля (WYSIWYG). */
  occurrence?: number;
  /** Отпечаток версии текста на момент выделения. */
  revision?: number;
}

export interface VisibleTextMap {
  text: string;
  /** Для каждого видимого символа — безопасное начало разреза в исходнике. */
  boundaries: number[];
}

/** Быстрый отпечаток текста: отличает устаревший диапазон от актуального. */
export function contentRevision(text: string): number {
  let hash = 2166136261;
  const source = text ?? '';
  for (let index = 0; index < source.length; index += 1) {
    hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

function appendVisible(out: VisibleTextMap, value: string, boundary: number): void {
  for (let index = 0; index < value.length; index += 1) {
    out.text += value[index];
    out.boundaries.push(boundary);
  }
}

/** Разбор строчных марок с сохранением соответствия видимых символов исходнику. */
function scanInlineVisible(line: string, lineStart: number, out: VisibleTextMap): void {
  let index = 0;
  while (index < line.length) {
    const footnote = line.startsWith('[^', index)
      ? /^\[\^(\d+)\]/.exec(line.slice(index))
      : null;
    if (footnote) {
      const rawAt = lineStart + index;
      // WYSIWYG показывает номер сноски, а не синтаксис `[^N]`.
      appendVisible(out, footnote[1], rawAt);
      index += footnote[0].length;
      continue;
    }
    const mark = INLINE_ORDER.find(item => line.startsWith(item.open, index));
    if (mark) {
      const close = findInlineClose(line, index + mark.open.length, mark.close);
      if (close >= 0) {
        const inner = line.slice(index + mark.open.length, close);
        const before = out.boundaries.length;
        scanInlineVisible(inner, lineStart + index + mark.open.length, out);
        // Разрез внутри марки оставил бы висящие `**`/`*`: граница — перед
        // открывающим маркером, чтобы разметка оставалась целой.
        const openBoundary = lineStart + index;
        for (let cursor = before; cursor < out.boundaries.length; cursor += 1) {
          out.boundaries[cursor] = openBoundary;
        }
        index = close + mark.close.length;
        continue;
      }
    }
    appendVisible(out, line[index], lineStart + index);
    index += 1;
  }
}

/**
 * Видимый текст главы и карта безопасных границ разреза. Приближен к тому,
 * что видит WYSIWYG: строчные маркеры скрыты, номера сносок показаны цифрами,
 * разрыв сцены — `* * *`. Нужен только для поиска выбранного вхождения в
 * исходной разметке.
 */
export function buildVisibleTextMap(content: string): VisibleTextMap {
  const source = content ?? '';
  const out: VisibleTextMap = { text: '', boundaries: [] };
  const lines = source.split('\n');
  let offset = 0;
  lines.forEach((raw, lineIndex) => {
    if (lineIndex > 0) {
      out.text += '\n';
      out.boundaries.push(Math.max(0, offset - 1));
    }
    const trimmed = raw.trim();
    const marker = parseImageMarker(raw);
    if (marker) {
      // В WYSIWYG у figure видна подпись; без подписи видимого текста нет.
      if (marker.caption) appendVisible(out, marker.caption, offset);
    } else if (isSceneBreakLine(trimmed)) {
      appendVisible(out, SCENE_BREAK, offset);
    } else if (parseFootnoteLine(raw) !== null) {
      appendVisible(out, trimmed, offset + Math.max(0, raw.indexOf(trimmed)));
    } else if (isQuoteLine(raw)) {
      const prefix = /^>\s?/.exec(raw)?.[0].length ?? 0;
      scanInlineVisible(raw.slice(prefix), offset + prefix, out);
    } else {
      scanInlineVisible(raw, offset, out);
    }
    offset += raw.length + 1;
  });
  return out;
}

function findLiteralRange(
  content: string,
  selectedText: string,
  occurrence?: number
): { start: number; end: number } | null {
  if (occurrence === undefined) {
    const first = content.indexOf(selectedText);
    if (first < 0) return null;
    // Неоднозначное выделение без позиции — отказ, а не разрез наугад.
    if (content.indexOf(selectedText, first + selectedText.length) >= 0) return null;
    return { start: first, end: first + selectedText.length };
  }
  let from = 0;
  for (let seen = 0; ; seen += 1) {
    const at = content.indexOf(selectedText, from);
    if (at < 0) return null;
    if (seen === occurrence) return { start: at, end: at + selectedText.length };
    from = at + selectedText.length;
  }
}

function findVisibleOccurrence(
  content: string,
  selectedText: string,
  occurrence: number
): { start: number; end: number } | null {
  const map = buildVisibleTextMap(content);
  let from = 0;
  for (let seen = 0; ; seen += 1) {
    const at = map.text.indexOf(selectedText, from);
    if (at < 0) return null;
    if (seen === occurrence) {
      const start = map.boundaries[at];
      if (start === undefined) return null;
      const last = map.boundaries[at + selectedText.length - 1];
      return { start, end: (last ?? start) + 1 };
    }
    from = at + Math.max(1, selectedText.length);
  }
}

/**
 * Диапазон выделенного фрагмента в тексте; `null` — фрагмент не найден,
 * неоднозначен или диапазон устарел.
 */
export function findSelectionRange(
  content: string,
  selectedText: string,
  occurrence?: number
): { start: number; end: number } | null {
  const probe = selectedText.trim();
  if (!probe) return null;
  if (occurrence !== undefined) return findVisibleOccurrence(content, probe, occurrence);
  return findLiteralRange(content, probe);
}

/**
 * Превратить выделение редактора (точный диапазон или вхождение WYSIWYG) в
 * проверенный диапазон исходного текста. Устаревший отпечаток/смещение даёт
 * `null`: лучше отменить действие, чем разрезать не то место.
 */
export function resolveSelectionRange(
  content: string,
  selection: string | TextSelection
): { start: number; end: number } | null {
  if (typeof selection === 'string') return findSelectionRange(content, selection);
  const text = selection.text.trim();
  if (!text) return null;
  if (
    selection.revision !== undefined &&
    selection.revision !== contentRevision(content)
  ) {
    return null;
  }
  if (selection.start !== undefined && selection.end !== undefined) {
    const { start, end } = selection;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end > content.length ||
      end <= start
    ) {
      return null;
    }
    const slice = content.slice(start, end);
    if (slice !== selection.text && slice.trim() !== text) return null;
    if (slice === selection.text) return { start, end };
    const leading = slice.length - slice.trimStart().length;
    return { start: start + leading, end: start + leading + text.length };
  }
  if (selection.occurrence !== undefined) {
    return findVisibleOccurrence(content, text, selection.occurrence);
  }
  return findLiteralRange(content, text);
}

/**
 * Вставляет разрыв сцены перед выделенным текстом. Если выделение не найдено
 * или неоднозначно, возвращает `null`: молча ставить разрыв в другое место нельзя.
 */
export function insertSceneBreakBeforeSelection(
  content: string,
  selection: string | TextSelection
): { value: string; at: number } | null {
  const range = resolveSelectionRange(content, selection);
  if (!range) return null;
  const edit = insertSceneBreak(content, range.start, range.start);
  return { value: edit.value, at: range.start };
}

/** Удаляет разрыв после сцены `sceneIndex`, объединяя её со следующей. */
export function mergeSceneWithNext(content: string, sceneIndex: number): string | null {
  const segments = splitSceneSegments(content);
  const segment = segments[sceneIndex];
  if (!segment?.breakAfter) return null;
  return (
    content.slice(0, segment.breakAfter.start) + content.slice(segment.breakAfter.end)
  );
}

/**
 * Делит главу на две части в начале выделенного фрагмента. Сноски
 * распределяются по частям вместе со ссылками; без сносок конкатенация частей
 * равна исходному тексту байт в байт.
 */
export function splitChapterAtSelection(
  content: string,
  selection: string | TextSelection
): { first: string; second: string; at: number } | null {
  const range = resolveSelectionRange(content, selection);
  if (!range) return null;
  const parts = splitFootnotesAt(content, range.start);
  return {
    first: parts.first,
    second: parts.second,
    at: range.start,
  };
}
