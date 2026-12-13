/**
 * Авторская разметка текста главы: один источник правды для редактора,
 * счётчиков объёма и экспорта.
 *
 * Синтаксис намеренно минимальный и «писательский», а не markdown:
 *
 * | Смысл                  | Синтаксис   |
 * |------------------------|-------------|
 * | Курсив                 | `*текст*`   |
 * | Выделение (полужирный) | `**текст**` |
 * | Подчёркивание          | `__текст__` |
 * | Цитата (эпиграф)       | `> текст`   |
 * | Системный блок (ЛитРПГ)| `[[текст]]` |
 * | Иллюстрация            | `![[img:<assetId>|Подпись]]` |
 *
 * Маркеры остаются в тексте как обычные символы: книга хранится в том виде, в
 * каком её написал автор, а редактор лишь подсвечивает разметку. Поэтому
 * `stripEditorMarkup` — единственный способ получить «чистый» текст для
 * счётчиков объёма и текстовых выгрузок.
 *
 * Этот файл — публичный адрес модуля: здесь живёт сам **формат** (разбор на
 * сегменты и снятие маркеров), а примитивы, правки и HTML-сборка вынесены в
 * соседние листовые модули (`editorMarkupCore`, `editorMarkupImages`,
 * `editorMarkupEdit`, `editorMarkupHtml`) и реэкспортируются ниже. Импортёрам
 * (`19` файлов) путь менять не нужно, а цикла импортов нет: листья не тянут
 * баррель.
 */
import { parseFootnoteLine, stripFootnoteRefs } from './footnotes';
import {
  INLINE_ORDER,
  findInlineClose,
  isQuoteLine,
  isSceneBreakLine,
  type EditorSegment,
} from './editorMarkupCore';
import { parseImageMarker } from './editorMarkupImages';

export {
  EDITOR_MARKS,
  INLINE_MARKERS,
  LIST_PREFIX,
  QUOTE_PREFIX,
  SCENE_BREAK,
  isDialogueLine,
  isListLine,
  isQuoteLine,
  isSceneBreakLine,
  type EditorMarkDefinition,
  type EditorMarkIcon,
  type EditorMarkId,
  type EditorSegment,
  type InlineMarkId,
  type LineMarkId,
} from './editorMarkupCore';

export {
  IMAGE_LOST_NOTE,
  countImageMarkers,
  formatImageMarker,
  imageMarkersToText,
  parseImageMarker,
  type ImageMarker,
} from './editorMarkupImages';

export {
  applyMarkToRange,
  insertSceneBreak,
  toggleInlineMark,
  toggleList,
  toggleQuote,
  type EditorEdit,
} from './editorMarkupEdit';

export {
  editorMarkupToHtml,
  footnotesAsideHtml,
  type HtmlMarkupContext,
} from './editorMarkupHtml';

/**
 * Разбор текста на сегменты подсветки. Конкатенация `text` сегментов всегда
 * равна исходной строке — это позволяет рисовать слой подсветки поверх поля
 * без «сдвига» символов.
 *
 * Вложенные марки не рекурсируются: внутренняя разметка остаётся видимым
 * текстом внутри внешнего сегмента — подсветке этого достаточно.
 */
export function parseEditorMarkup(text: string): EditorSegment[] {
  const segments: EditorSegment[] = [];

  const push = (type: EditorSegment['type'], value: string) => {
    if (!value) return;
    const last = segments[segments.length - 1];
    if (last && last.type === type) last.text += value;
    else segments.push({ type, text: value });
  };

  /**
   * Обычный текст с метками сносок: `[^1]` подсвечивается как маркер, а не
   * тонет в прозе — иначе автор не видит, где стоит сноска.
   */
  const pushPlain = (value: string) => {
    if (!value) return;
    let cursor = 0;
    for (const match of value.matchAll(/\[\^\d+\]/g)) {
      const at = match.index ?? 0;
      if (at > cursor) push('text', value.slice(cursor, at));
      push('footnote', match[0]);
      cursor = at + match[0].length;
    }
    if (cursor < value.length) push('text', value.slice(cursor));
  };

  const pushLine = (line: string) => {
    // Маркер иллюстрации разбирается **до** системных блоков: `![[img:…]]`
    // начинается с `!`, но внутри есть `[[`, и системный парсер иначе съел бы
    // половину маркера, оставив висеть `!` и подпись как прозу.
    if (parseImageMarker(line)) {
      push('image', line);
      return;
    }
    // Разрыв сцены — до разбора курсива: `* * *` иначе выглядел бы как марка.
    if (isSceneBreakLine(line)) {
      push('scene', line);
      return;
    }
    // Строка-определение сноски (`[^1]: …`) — служебная, подсвечивается целиком.
    if (parseFootnoteLine(line) !== null) {
      push('footnote', line);
      return;
    }
    if (isQuoteLine(line)) {
      push('quote', line);
      return;
    }
    let index = 0;
    let plainStart = 0;
    while (index < line.length) {
      const mark = INLINE_ORDER.find(item => line.startsWith(item.open, index));
      if (!mark) {
        index += 1;
        continue;
      }
      const close = findInlineClose(line, index + mark.open.length, mark.close);
      if (close < 0) {
        index += 1;
        continue;
      }
      if (index > plainStart) pushPlain(line.slice(plainStart, index));
      const end = close + mark.close.length;
      push(mark.id, line.slice(index, end));
      index = end;
      plainStart = end;
    }
    if (plainStart < line.length) pushPlain(line.slice(plainStart));
  };

  text.split('\n').forEach((line, index) => {
    if (index > 0) push('text', '\n');
    pushLine(line);
  });

  return segments;
}

/** Снятие строчных маркеров внутри строки (без учёта цитаты). */
function stripInlineMarkup(line: string): string {
  return line
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');
}

/**
 * Текст без маркеров разметки — для счётчиков объёма и текстовых выгрузок.
 * Маркеры цитаты снимаются с начала строки, сами строки сохраняются.
 */
export function stripEditorMarkup(text: string | null | undefined): string {
  if (!text) return '';
  return stripFootnoteRefs(text)
    .split('\n')
    .map(line => {
      // Маркер иллюстрации — не проза: ни id, ни подпись не должны попадать в
      // счётчики слов и в автоназвание главы. Строка остаётся пустой.
      if (parseImageMarker(line)) return '';
      // Разрыв сцены — знак структуры, а не слово: `* * *` не считается прозой.
      if (isSceneBreakLine(line)) return '';
      return stripInlineMarkup(line.replace(/^>\s?/, '').replace(/^\s*•\s?/, ''));
    })
    .join('\n');
}
