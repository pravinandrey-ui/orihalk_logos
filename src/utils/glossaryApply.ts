/**
 * Связь словаря терминов с текстом: где термин встречается и как его расшифровать
 * сноской.
 *
 * Правило проекта: **молча текст не правится**. Действие «Расшифровать сноской»
 * сначала показывает место (глава и абзац), и только после подтверждения автора
 * в главу первого употребления встаёт метка `[^N]`, а расшифровка — текстом
 * сноски. Поэтому здесь две части: чистый поиск (его показывает диалог) и чистая
 * вставка (её применяет стор).
 */
import type { Book, Chapter } from '../types/book';
import type { BookTerm } from '../types/glossary';
import { attachFootnoteAt } from './footnotes';

interface TermUse {
  chapterId: string;
  /** Номер главы в книге (для подписи «расшифрован в главе 3»). */
  chapterNumber: number;
  chapterTitle: string;
  /** Номер абзаца внутри главы (0-based) — «глава 3, абзац 2». */
  paragraph: number;
  /** Смещение начала термина в тексте главы. */
  index: number;
}

/** Сколько раз термин встречается в тексте глав (без учёта регистра). */
export function countTermUses(chapters: Chapter[], term: string, chapterIds?: Set<string>): number {
  const needle = term.trim().toLowerCase();
  if (!needle) return 0;
  let total = 0;
  for (const chapter of chapters) {
    if (chapterIds && !chapterIds.has(chapter.id)) continue;
    total += countOccurrences(chapter.content ?? '', needle);
  }
  return total;
}

function countOccurrences(text: string, needle: string): number {
  if (!text || !needle) return 0;
  return countInLowered(text.toLowerCase(), needle);
}

/** Счёт в уже нормализованной (нижний регистр) строке — без повторного приведения. */
function countInLowered(haystack: string, needle: string): number {
  if (!haystack || !needle) return 0;
  let count = 0;
  let at = haystack.indexOf(needle);
  while (at >= 0) {
    count += 1;
    at = haystack.indexOf(needle, at + needle.length);
  }
  return count;
}

/**
 * Сколько раз каждый термин словаря встречается в тексте книги — один проход.
 *
 * `countTermUses` в цикле по терминам приводил бы каждую главу к нижнему
 * регистру по числу терминов (200 приведений на главу при каждом рендере
 * вкладки). Здесь текст главы нормализуется один раз, а термины считаются уже
 * по готовой строке. Ключ результата — `term.id`.
 */
export function countTermsUsage(
  chapters: Chapter[],
  terms: BookTerm[]
): Record<string, number> {
  const result: Record<string, number> = {};
  if (terms.length === 0) return result;
  const needles = terms.map(term => ({ id: term.id, needle: term.term.trim().toLowerCase() }));
  for (const term of terms) result[term.id] = 0;

  for (const chapter of chapters) {
    const haystack = (chapter.content ?? '').toLowerCase();
    if (!haystack) continue;
    for (const { id, needle } of needles) {
      if (!needle) continue;
      result[id] += countInLowered(haystack, needle);
    }
  }
  return result;
}

/**
 * Первое употребление термина в книге — по порядку глав, затем по тексту.
 *
 * Именно первое: расшифровка нужна там, где читатель встречает слово впервые.
 * Главы без поля `content` пропускаются, а черновики не различаются — автор
 * видит место до подтверждения и может отказаться.
 */
export function findFirstTermUse(book: Book, term: string): TermUse | null {
  const needle = term.trim().toLowerCase();
  if (!needle) return null;
  for (const chapter of book.chapters) {
    const text = chapter.content ?? '';
    const index = text.toLowerCase().indexOf(needle);
    if (index < 0) continue;
    return {
      chapterId: chapter.id,
      chapterNumber: chapter.number,
      chapterTitle: chapter.title,
      paragraph: paragraphIndexAt(text, index),
      index,
    };
  }
  return null;
}

/** Номер абзаца (разделитель — пустая строка) для смещения в тексте. */
export function paragraphIndexAt(text: string, index: number): number {
  const before = text.slice(0, Math.max(0, index));
  return before.split(/\n{2,}/).length - 1;
}

/**
 * Вставить метку и сноску-расшифровку.
 *
 * Возвращает новый текст и диапазон, который нужно выделить: автор сразу видит
 * текст сноски — то, что легло в главу.
 */
export function applyTermFootnote(
  content: string,
  use: Pick<TermUse, 'index'>,
  term: string,
  definition: string
): { value: string; selectionStart: number; selectionEnd: number } {
  return attachFootnoteAt(content, use.index, term.trim().length, definition.trim());
}

/** Подпись места для диалога подтверждения: «глава 3 «Имя», абзац 2». */
export function describeTermUse(use: TermUse): string {
  const title = use.chapterTitle?.trim();
  const named = title ? `глава ${use.chapterNumber} «${title}»` : `глава ${use.chapterNumber}`;
  return `${named}, абзац ${use.paragraph + 1}`;
}
