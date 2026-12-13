/**
 * Правки текста марками: оборачивание, префиксы строк, разрыв сцены.
 *
 * Живёт отдельным модулем от разбора: правка — это `value` + выделение, а
 * разбор — сегменты подсветки. Баррель (`editorMarkup.ts`) реэкспортирует оба,
 * поэтому импортёрам путь менять не нужно.
 */
import { insertFootnote } from './footnotes';
import {
  INLINE_MARKERS,
  LIST_PREFIX,
  QUOTE_PREFIX,
  SCENE_BREAK,
  isListLine,
  isQuoteLine,
  type EditorMarkId,
  type InlineMarkId,
} from './editorMarkupCore';

/** Результат правки текста маркой: новое значение и новое выделение. */
export interface EditorEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Сколько раз `needle` встречается в `haystack` (без перекрытий). */
function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = haystack.indexOf(needle);
  while (from >= 0) {
    count += 1;
    from = haystack.indexOf(needle, from + needle.length);
  }
  return count;
}

/**
 * Пара маркеров, внутри которой лежит выделение в **одной строке**.
 *
 * Нужна для снятия марки, когда её символы не примыкают к краям выделения
 * (`**жирный**`, выделено «ирн»). Для одинаковых открывающего и закрывающего
 * (`**`, `*`, `__`) пара считается настоящей, только если слева нечётное число
 * вхождений: иначе последний `**` — закрывающий, а не открывающий.
 */
function enclosingMarkers(
  text: string,
  start: number,
  end: number,
  open: string,
  close: string
): { openAt: number; closeAt: number } | null {
  const before = text.slice(0, start);
  const closeAtRelative = text.slice(end).indexOf(close);
  if (closeAtRelative < 0) return null;
  const openAt = before.lastIndexOf(open);
  if (openAt < 0) return null;
  // Выделение внутри самих символов маркера — не наша пара.
  if (openAt + open.length > start) return null;
  if (open === close && countOccurrences(before, open) % 2 === 0) return null;

  const closeAt = end + closeAtRelative;
  // Между маркерами не должно быть ещё одной такой же пары: иначе это два
  // разных фрагмента, и снятие склеило бы их в один.
  if (open === close && countOccurrences(text.slice(openAt + open.length, closeAt), open) % 2 !== 0) {
    return null;
  }
  return { openAt, closeAt };
}

/**
 * Оборачивание/снятие строчной марки на выделении.
 *
 * Четыре случая: маркеры стоят снаружи выделения → снимаем; выделение само
 * начинается и кончается маркерами → снимаем их; выделение лежит **внутри**
 * пары маркеров → снимаем пару целиком (иначе появлялось бы `****` и вложенная
 * марка); иначе — оборачиваем. Пустая каретка получает пару маркеров с курсором
 * внутри.
 */
export function toggleInlineMark(
  text: string,
  start: number,
  end: number,
  mark: InlineMarkId
): EditorEdit {
  const { open, close } = INLINE_MARKERS[mark];
  const before = text.slice(0, start);
  const selected = text.slice(start, end);
  const after = text.slice(end);

  if (before.endsWith(open) && after.startsWith(close)) {
    return {
      value: before.slice(0, -open.length) + selected + after.slice(close.length),
      selectionStart: start - open.length,
      selectionEnd: end - open.length,
    };
  }

  if (
    selected.length >= open.length + close.length &&
    selected.startsWith(open) &&
    selected.endsWith(close)
  ) {
    const inner = selected.slice(open.length, selected.length - close.length);
    return {
      value: before + inner + after,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  const pair = enclosingMarkers(text, start, end, open, close);
  if (pair) {
    const value =
      text.slice(0, pair.openAt) +
      text.slice(pair.openAt + open.length, pair.closeAt) +
      text.slice(pair.closeAt + close.length);
    return {
      value,
      selectionStart: Math.max(pair.openAt, start - open.length),
      selectionEnd: Math.max(pair.openAt, end - open.length),
    };
  }

  return {
    value: `${before}${open}${selected}${close}${after}`,
    selectionStart: start + open.length,
    selectionEnd: end + open.length,
  };
}

/**
 * Цитата: префикс `> ` на каждой непустой строке выделения. Если все строки
 * уже цитаты — префикс снимается. Пустые строки остаются пустыми: висящий `>`
 * на абзацном разрыве выглядит как ошибка разметки.
 */
export function toggleQuote(text: string, start: number, end: number): EditorEdit {
  const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndSearch = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const lineEndIndex = text.indexOf('\n', lineEndSearch);
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;

  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const allQuoted = lines.every(line => !line.trim() || isQuoteLine(line));

  const nextLines = lines.map(line => {
    if (!line.trim()) return line;
    return allQuoted ? line.replace(/^>\s?/, '') : `${QUOTE_PREFIX}${line}`;
  });
  const nextBlock = nextLines.join('\n');

  // Сдвиг каретки = изменение префиксов строк до неё и в её собственной строке.
  const caretLine = text.slice(lineStart, start).split('\n').length - 1;
  let shift = 0;
  for (let i = 0; i <= caretLine && i < lines.length; i += 1) {
    shift += nextLines[i].length - lines[i].length;
  }

  const value = text.slice(0, lineStart) + nextBlock + text.slice(lineEnd);
  const selectionStart = Math.max(lineStart, Math.min(start + shift, lineStart + nextBlock.length));
  const selectionEnd = end === start ? selectionStart : lineStart + nextBlock.length;
  return { value, selectionStart, selectionEnd };
}

/**
 * Список: префикс `• ` на каждой непустой строке выделения; повторное нажатие
 * снимает его. Пустые строки остаются пустыми — висящий маркер на абзацном
 * разрыве выглядит как ошибка разметки.
 *
 * Почему `• `, а не `— `: тире в начале строки уже занято репликами диалога, и
 * список, отличимый от речи только по смыслу, ломал бы и вёрстку, и счётчики.
 */
export function toggleList(text: string, start: number, end: number): EditorEdit {
  const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndSearch = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const lineEndIndex = text.indexOf('\n', lineEndSearch);
  const lineEnd = lineEndIndex === -1 ? text.length : lineEndIndex;

  const block = text.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const meaningful = lines.filter(line => line.trim().length > 0);
  const allListed = meaningful.length > 0 && meaningful.every(line => isListLine(line));

  const nextLines = lines.map(line => {
    if (!line.trim()) return line;
    if (allListed) return line.replace(/^\s*•\s?/, '');
    return isListLine(line) ? line : `${LIST_PREFIX}${line}`;
  });
  const nextBlock = nextLines.join('\n');

  const caretLine = text.slice(lineStart, start).split('\n').length - 1;
  let shift = 0;
  for (let i = 0; i <= caretLine && i < lines.length; i += 1) {
    shift += nextLines[i].length - lines[i].length;
  }

  const value = text.slice(0, lineStart) + nextBlock + text.slice(lineEnd);
  const selectionStart = Math.max(lineStart, Math.min(start + shift, lineStart + nextBlock.length));
  const selectionEnd = end === start ? selectionStart : lineStart + nextBlock.length;
  return { value, selectionStart, selectionEnd };
}

/**
 * Разрыв сцены: отдельная строка `* * *`.
 *
 * Отдельной строкой, а не подряд с текстом: импортёр читает такой маркер как
 * разрыв сцены, а не как главу (`manuscriptImport/headings.ts`), и в выгрузке он
 * стоит по центру. Поэтому вокруг маркера гарантируются переводы строк.
 */
export function insertSceneBreak(text: string, start: number, end: number): EditorEdit {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const tail = after === '' || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const insert = `${lead}${SCENE_BREAK}${tail}`;
  const caret = start + insert.length;
  return { value: before + insert + after, selectionStart: caret, selectionEnd: caret };
}

/**
 * Единая точка применения марки.
 *
 * Четыре поведения, и все они живут здесь, а не в редакторах: строчные
 * оборачивают фрагмент, цитата и список ставят префикс строк, разрыв сцены
 * вставляет отдельную строку, сноска уводит выделение в конец главы. Оба
 * редактора (поле и WYSIWYG) зовут одну функцию — расхождение невозможно.
 */
export function applyMarkToRange(
  text: string,
  start: number,
  end: number,
  mark: EditorMarkId
): EditorEdit {
  if (mark === 'quote') return toggleQuote(text, start, end);
  if (mark === 'list') return toggleList(text, start, end);
  if (mark === 'scene') return insertSceneBreak(text, start, end);
  if (mark === 'footnote') return insertFootnote(text, start, end);
  return toggleInlineMark(text, start, end, mark);
}
