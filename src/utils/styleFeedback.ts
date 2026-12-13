/**
 * Метки стиля главы: обрезка цитаты, нормализация и блок промпта.
 *
 * Модуль чистый (без React и сторов): обрезку, дедуп и текст блока проверяют
 * юнит-тесты, а редактор, правая панель и сборщик промптов только вызывают его.
 *
 * Цитата сильна как few-shot и вредна как закон, поэтому метки уходят **только**
 * в промпт этой главы (`[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]`), а в стиль книги
 * переносятся формулировкой — через `StyleRulesDialog`, не копированием текста.
 */
import type { Chapter } from '../types/book';
import {
  STYLE_NOTE_MAX,
  STYLE_QUOTE_MAX,
  type ChapterStyleFeedback,
  type StyleMark,
  type StyleNote,
} from '../types/styleFeedback';

/** Хвост обрезанного текста: многоточие, а не обрубок слова. */
const ELLIPSIS = '…';

function collapse(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

/**
 * Индекс сразу после последнего знака конца предложения в строке.
 * `0` — границы предложения нет.
 */
function lastSentenceEnd(text: string): number {
  const re = /[.!?…]+(?=\s|$)/g;
  let end = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    end = match.index + match[0].length;
  }
  return end;
}

/**
 * Обрезка цитаты: сначала по границе предложения, иначе по границе слова с
 * многоточием. Обрезка «в середине слова» даёт мусорный few-shot — модель
 * копирует обрубок как приём.
 */
export function clampQuote(text: string, max = STYLE_QUOTE_MAX): string {
  const flat = collapse(text);
  if (flat.length <= max) return flat;

  const slice = flat.slice(0, max);
  const sentenceEnd = lastSentenceEnd(slice);
  // Короткий «огрызок» первого предложения хуже цельной фразы по словам.
  if (sentenceEnd >= max * 0.4) return slice.slice(0, sentenceEnd).trimEnd();

  const wordEnd = slice.lastIndexOf(' ');
  const base = (wordEnd > 0 ? slice.slice(0, wordEnd) : slice)
    .replace(/[,;:—–-]+$/, '')
    .trimEnd();
  return `${base}${ELLIPSIS}`;
}

/** Заметка/«почему»: пробелы схлопнуты, длина ограничена, пустое — `undefined`. */
export function clampNote(text?: string | null, max = STYLE_NOTE_MAX): string | undefined {
  const flat = collapse(text || '');
  if (!flat) return undefined;
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}${ELLIPSIS}`;
}

/**
 * Нормализация меток и заметок: обрезка, снятие пустых и повторов.
 *
 * Дедуп — по вердикту и тексту цитаты (для заметок — по тексту): автор может
 * дважды выделить один и тот же фрагмент, но в промпте он должен быть один раз.
 * Порядок сохраняется — он же порядок карточек в панели.
 */
export function normalizeFeedback(
  feedback?: ChapterStyleFeedback | null
): ChapterStyleFeedback {
  const marks: StyleMark[] = [];
  const marksSeen = new Set<string>();
  for (const mark of feedback?.marks || []) {
    const quote = clampQuote(mark?.quote || '');
    if (!quote) continue;
    // Дедуп — про промпт: склеиваются только актуальные пункты, иначе автор
    // терял бы историю («применено» и «устарело» с одинаковой цитатой — разные
    // записи о разных проходах).
    const dedupe = mark.appliedAt === undefined && mark.orphanedAt === undefined;
    const key = `${mark.verdict}|${quote.toLowerCase()}`;
    if (dedupe && marksSeen.has(key)) continue;
    if (dedupe) marksSeen.add(key);
    marks.push({
      ...mark,
      quote,
      note: clampNote(mark.note),
    });
  }

  const notes: StyleNote[] = [];
  const notesSeen = new Set<string>();
  for (const note of feedback?.notes || []) {
    const text = clampNote(note?.text) || '';
    if (!text) continue;
    // Заметка с цитатой и без неё — разные замечания об одном месте главы:
    // ключ дедупа поэтому пара «цитата + текст», а не текст.
    const quote = clampQuote(note?.quote || '');
    const dedupe = note.appliedAt === undefined && note.orphanedAt === undefined;
    const key = `${quote.toLowerCase()}|${text.toLowerCase()}`;
    if (dedupe && notesSeen.has(key)) continue;
    if (dedupe) notesSeen.add(key);
    notes.push({ ...note, text, ...(quote ? { quote } : {}) });
  }

  return { marks, notes };
}

/**
 * Пункт ещё говорит о текущем тексте: не применён, не устарел и не перенесён в
 * правила книги (`promotedAt` — формулировка уже живёт в стиле книги, повторять
 * её примером в промпте незачем).
 */
export function speaksForCurrentText(item: StyleMark | StyleNote): boolean {
  return (
    item.appliedAt === undefined && item.orphanedAt === undefined && item.promotedAt === undefined
  );
}

/** Есть ли что передавать в промпт (актуальные замечания). */
export function hasStyleFeedback(feedback?: ChapterStyleFeedback | null): boolean {
  const normalized = normalizeFeedback(feedback);
  return [...normalized.marks, ...normalized.notes].some(speaksForCurrentText);
}

function quoteLine(mark: StyleMark, prefix: string): string {
  const note = mark.note ? ` — почему: ${mark.note}` : '';
  return `${prefix}«${mark.quote}»${note}`;
}

/**
 * Блок меток для промпта ревизии и редактуры: `''` — меток нет (заголовок не
 * висит пустым). Цитаты дословные: модель правит именно эти фрагменты.
 */
export function buildStyleFeedbackBlock(chapter?: Pick<Chapter, 'styleFeedback'> | null): string {
  const feedback = normalizeFeedback(chapter?.styleFeedback);
  // Только актуальные: применённые, устаревшие и перенесённые в правила пункты
  // в промпт не едут. Фильтр здесь — единственное место, агенты по месту не
  // фильтруют.
  const marks = feedback.marks.filter(speaksForCurrentText);
  const notes = feedback.notes.filter(speaksForCurrentText);
  if (marks.length === 0 && notes.length === 0) return '';

  const good = marks.filter(mark => mark.verdict === 'good');
  const bad = marks.filter(mark => mark.verdict === 'bad');

  const parts: string[] = [
    '[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]',
    'Автор прочитал эту главу и отметил фрагменты. Это дословные цитаты из текста — правь в первую очередь их, а не соседние сцены.',
  ];
  if (good.length > 0) {
    parts.push(
      `ТАК ХОРОШО (сохрани этот приём):\n${good.map(mark => quoteLine(mark, '- ')).join('\n')}`
    );
  }
  if (bad.length > 0) {
    parts.push(
      `ТАК ПЛОХО (так не пиши, приём убери):\n${bad.map(mark => quoteLine(mark, '- ')).join('\n')}`
    );
  }
  if (notes.length > 0) {
    // Цитата у заметки — якорь: без неё модель не знает, о каком месте главы
    // речь, и «больше действия» превращается в общий совет.
    parts.push(
      `ЗАМЕТКИ АВТОРА:\n${notes
        .map(note => (note.quote ? `- «${note.quote}» — ${note.text}` : `- ${note.text}`))
        .join('\n')}`
    );
  }
  parts.push(
    'Цитаты — примеры приёма, а не текст, который нужно вставить снова: меняй манеру фрагмента, а не его смысл.'
  );

  return parts.join('\n');
}

/**
 * Сводка «что именно исправить» по замечаниям автора — только актуальные
 * пункты. Удачные метки сюда не идут: это пример, а не правка.
 *
 * **В паспорт правок сводка больше не попадает** (`RevisionBrief.styleNotes` —
 * поле без писателей): те же цитаты ревизор получает блоком
 * `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]`. Сводка осталась проверкой «есть ли что
 * править» у кнопки «Переписать по замечаниям» и источником для справки в
 * диалоге критика.
 */
export function buildStyleFeedbackSummary(feedback?: ChapterStyleFeedback | null): string[] {
  const normalized = normalizeFeedback(feedback);
  const lines: string[] = [];
  for (const mark of normalized.marks.filter(speaksForCurrentText)) {
    if (mark.verdict !== 'bad') continue;
    const note = mark.note ? ` — ${mark.note}` : '';
    lines.push(`Так плохо: «${mark.quote}»${note}`);
  }
  for (const note of normalized.notes.filter(speaksForCurrentText)) {
    lines.push(note.quote ? `Заметка: «${note.quote}» — ${note.text}` : note.text);
  }
  return lines;
}
