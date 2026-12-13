/**
 * Примитивы авторской разметки: типы, реестр полосы форматирования, префиксы и
 * предикаты строк.
 *
 * Листовой модуль: он не импортирует ничего, кроме соседних `.ts`, которые сам
 * не тянет `editorMarkup.ts`. Так баррель может реэкспортировать из
 * `editorMarkupEdit`/`editorMarkupHtml`, не создавая цикла импортов.
 *
 * Сам синтаксис описан в `editorMarkup.ts` — публичном адресе модуля.
 */

export type EditorMarkId =
  | 'italic'
  | 'bold'
  | 'underline'
  | 'quote'
  | 'system'
  | 'footnote'
  | 'list'
  | 'scene';

/** Марки, которые оборачивают фрагмент строки парой символов. */
export type InlineMarkId = Extract<EditorMarkId, 'italic' | 'bold' | 'underline' | 'system'>;

/** Марки, которые ставятся в начало строки или отдельной строкой. */
export type LineMarkId = Extract<EditorMarkId, 'quote' | 'list' | 'scene'>;

/** Иконка кнопки панели: реестр знает, чем марка рисуется (панель — только маппинг). */
export type EditorMarkIcon =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'quote'
  | 'terminal'
  | 'footnote'
  | 'list'
  | 'scene';

export interface EditorMarkDefinition {
  id: EditorMarkId;
  label: string;
  /** Что делает марка и какой хоткей её ставит — для тултипа кнопки. */
  hint: string;
  icon: EditorMarkIcon;
}

/**
 * Порядок кнопок панели форматирования.
 *
 * Новый инструмент = одна запись здесь + поддержка в разборе/сборке DOM
 * (`utils/editorDom.ts`) + тест. Панель (`FormatRail`) и горячие клавиши
 * читают этот же реестр, поэтому «кнопка есть, а хоткея нет» не бывает.
 */
export const EDITOR_MARKS: readonly EditorMarkDefinition[] = [
  { id: 'bold', label: 'Выделение', hint: 'Полужирный: **текст** · Ctrl/Cmd+B', icon: 'bold' },
  { id: 'italic', label: 'Курсив', hint: 'Курсив: *текст* · Ctrl/Cmd+I', icon: 'italic' },
  {
    id: 'underline',
    label: 'Подчёркивание',
    hint: 'Подчёркивание: __текст__ · Ctrl/Cmd+U',
    icon: 'underline',
  },
  {
    id: 'quote',
    label: 'Цитата',
    hint: 'Эпиграф: строка начинается с «> » · Ctrl/Cmd+Shift+Q',
    icon: 'quote',
  },
  {
    id: 'system',
    label: 'Системное сообщение',
    hint: 'Блок интерфейса ЛитРПГ: [[текст]] · Ctrl/Cmd+Shift+S',
    icon: 'terminal',
  },
  {
    id: 'footnote',
    label: 'Сноска',
    hint: 'Сноска: метка [^1] в тексте, пояснение — строкой в конце главы · Ctrl/Cmd+Shift+N',
    icon: 'footnote',
  },
  {
    id: 'list',
    label: 'Список',
    hint: 'Строчный список: «• » в начале каждой выделенной строки · Ctrl/Cmd+Shift+L',
    icon: 'list',
  },
  {
    id: 'scene',
    label: 'Разрыв сцены',
    hint: 'Разрыв сцены: отдельная строка «* * *» · Ctrl/Cmd+Shift+D',
    icon: 'scene',
  },
];

/** Маркер строчного списка. Тире занято репликами диалога, поэтому `• `. */
export const LIST_PREFIX = '• ';

/** Разрыв сцены отдельной строкой. Импортёр читает его как разрыв, а не главу. */
export const SCENE_BREAK = '* * *';

/** Префикс цитаты (эпиграфа) в начале строки. */
export const QUOTE_PREFIX = '> ';

/** Открывающий и закрывающий маркеры строчных марок. */
export const INLINE_MARKERS: Record<InlineMarkId, { open: string; close: string }> = {
  bold: { open: '**', close: '**' },
  italic: { open: '*', close: '*' },
  underline: { open: '__', close: '__' },
  system: { open: '[[', close: ']]' },
};

/** Порядок разбора строчных марок: `**` раньше `*`, `__` раньше одиночных. */
export const INLINE_ORDER: Array<{ id: InlineMarkId; open: string; close: string }> = [
  { id: 'bold', open: '**', close: '**' },
  { id: 'underline', open: '__', close: '__' },
  { id: 'system', open: '[[', close: ']]' },
  { id: 'italic', open: '*', close: '*' },
];

/** Куски текста для подсветки: маркеры входят в свой же сегмент. */
export interface EditorSegment {
  type: EditorMarkId | 'text' | 'image';
  /** Ровно те символы исходного текста, что попали в сегмент. */
  text: string;
}

/**
 * Строка-разрыв сцены: `* * *`, `***`, `---`, `___`.
 *
 * Тот же набор, что понимает импортёр (`manuscriptImport/headings.ts`), иначе
 * выгруженная книга при повторном импорте распознавалась бы иначе, чем была
 * написана.
 */
export function isSceneBreakLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  return /^(\*\s*){3,}$/.test(trimmed) || /^(-\s*){3,}$/.test(trimmed) || /^(_\s*){3,}$/.test(trimmed);
}

/** Строка-элемент строчного списка (`• текст`). */
export function isListLine(line: string): boolean {
  return /^\s*•\s?/.test(line);
}

/** Признак строки-цитаты (`> текст`). */
export function isQuoteLine(line: string): boolean {
  return /^>\s?/.test(line);
}

/**
 * Признак реплики диалога: строка начинается с тире — `—`, `–` или `- `.
 *
 * Нужен только слою показа (литературный отступ абзаца в редакторе): реплики
 * в книжной вёрстке идут без отступа первой строки. Дефис без пробела
 * (`-без пробела`) репликой не считается — это может быть частью слова или
 * списка. Сама разметка в книге не меняется: предикат ничего не пишет.
 */
export function isDialogueLine(line: string): boolean {
  const trimmed = line.trimStart();
  if (!trimmed) return false;
  if (trimmed.startsWith('—') || trimmed.startsWith('–')) return true;
  return trimmed.startsWith('- ');
}

/** Поиск закрывающего маркера: одиночная `*` не закрывает `**`. */
export function findInlineClose(line: string, from: number, marker: string): number {
  const at = line.indexOf(marker, from);
  if (at < 0) return -1;
  if (marker === '*') {
    const isDouble = line[at + 1] === '*' || line[at - 1] === '*';
    return isDouble ? findInlineClose(line, at + 1, marker) : at;
  }
  return at;
}
