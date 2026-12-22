/**
 * «Ход глав» для финализатора и аудитора: вся книга по порядку одной строкой на
 * главу плюс конец последней главы как факт чтения.
 *
 * Почему не «пять последних глав по 200 символов»: финал оценивается по **всей**
 * книге — линия, открытая в третьей главе и не тронутая в десятой, видна только
 * в полном ходе. Бюджет здесь один и он в константах: промпт финала не может
 * незаметно вырасти, не пройдя через этот модуль.
 *
 * Источник строки — `summary` → `plan` → начало текста: паспорт главы есть не
 * всегда, а план без текста — тоже факт книги.
 */
import type { Book, Chapter } from '../types/book';
import { isMainlineChapter } from './narrativeGraph';

/** Общий бюджет блока `[ХОД ГЛАВ]` в символах. */
export const FINALE_DIGEST_CHAR_BUDGET = 6000;
/** Длина одной строки главы: больше — уже не «ход», а пересказ. */
const FINALE_CHAPTER_LINE_CAP = 260;
/** Последние N глав всегда идут отдельными строками, даже при сжатии. */
export const FINALE_LAST_CHAPTERS_DETAILED = 3;
/** Длина хвоста последней главы — то, как финал читается на самом деле. */
export const FINALE_LAST_TAIL_CAP = 2000;
/** Саммари главы в `[ПЛАН ОСТАВШИХСЯ ГЛАВ]` и синопсис в факте книги. */
export const FINALE_SUMMARY_CAP = 320;
export const FINALE_SYNOPSIS_CAP = 600;

function shorten(text: string | undefined, limit: number): string {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, limit - 1).trimEnd()}…`;
}

/** Что сказать про главу: паспорт важнее плана, план — важнее начала текста. */
function chapterDigestSource(chapter: Chapter): string {
  const summary = chapter.summaryStale ? '' : (chapter.summary || '').trim();
  if (summary) return summary;
  const plan = chapter.planStale ? '' : (chapter.plan || '').trim();
  if (plan) return plan;
  return (chapter.content || '').trim();
}

/** Главы основной линии по порядку: варианты веток ход книги не меняют. */
function digestChapters(book: Book): Chapter[] {
  return [...book.chapters].filter(isMainlineChapter).sort((a, b) => a.number - b.number);
}

function chapterLine(chapter: Chapter): string {
  const title = (chapter.title || '').trim() || `глава ${chapter.number}`;
  return `Глава ${chapter.number} «${title}» — итог: ${shorten(
    chapterDigestSource(chapter),
    FINALE_CHAPTER_LINE_CAP
  )}`;
}

function groupLine(chapters: Chapter[]): string {
  if (chapters.length === 0) return '';
  const first = chapters[0];
  const last = chapters[chapters.length - 1];
  if (chapters.length === 1) return chapterLine(first);
  const head = shorten(chapterDigestSource(first), 140);
  const tail = shorten(chapterDigestSource(last), 140);
  return `Главы ${first.number}–${last.number} — ${head}${tail ? ` … ${tail}` : ''}`;
}

/**
 * Строки блока. Пока бюджет позволяет — по строке на главу; при перерасходе
 * ранние главы сжимаются группами, а последние три остаются отдельными: без них
 * финализатор не видит, чем книга подошла к развязке.
 */
export function chapterDigestLines(book: Book): string[] {
  const chapters = digestChapters(book).filter(chapter => chapterDigestSource(chapter).length > 0);
  if (chapters.length === 0) return [];
  const full = chapters.map(chapterLine);
  if (full.join('\n').length <= FINALE_DIGEST_CHAR_BUDGET) return full;

  const detailedCount = Math.min(FINALE_LAST_CHAPTERS_DETAILED, chapters.length);
  const head = chapters.slice(0, chapters.length - detailedCount);
  const tail = chapters.slice(chapters.length - detailedCount).map(chapterLine);

  for (let size = 2; size <= Math.max(2, head.length); size++) {
    const groups: string[] = [];
    for (let index = 0; index < head.length; index += size) {
      groups.push(groupLine(head.slice(index, index + size)));
    }
    const lines = [...groups.filter(Boolean), ...tail];
    if (lines.join('\n').length <= FINALE_DIGEST_CHAR_BUDGET) return lines;
  }

  // Даже по группам не влезает — одна строка на всю раннюю часть плюс деталь.
  return [groupLine(head), ...tail].filter(Boolean);
}

/** Блок `[ХОД ГЛАВ]`; пустая строка, если в книге ещё нечего рассказывать. */
export function buildChapterDigestBlock(book: Book): string {
  const lines = chapterDigestLines(book);
  if (lines.length === 0) return '';
  return ['[ХОД ГЛАВ]', ...lines].join('\n');
}

/** Блок `[КОНЕЦ ПОСЛЕДНЕЙ ГЛАВЫ]`: последние символы текста, а не плана. */
export function buildLastChapterTail(book: Book): string {
  const chapters = digestChapters(book).filter(chapter => (chapter.content || '').trim().length > 0);
  const last = chapters[chapters.length - 1];
  if (!last) return '';
  const content = (last.content || '').trim();
  const tail = content.length > FINALE_LAST_TAIL_CAP ? content.slice(-FINALE_LAST_TAIL_CAP) : content;
  const title = (last.title || '').trim() || `глава ${last.number}`;
  return [
    '[КОНЕЦ ПОСЛЕДНЕЙ ГЛАВЫ]',
    `Глава ${last.number} «${title}» — последние ${tail.length} символов:`,
    tail,
  ].join('\n');
}
