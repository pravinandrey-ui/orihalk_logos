/** Контекст аналитических агентов и общий тип токен-хендлера. */

import { Book } from '../../types/book';
import { getRelevantContext } from '../../utils/contextBuilder';

export type TokenHandler = (chunk: string) => void;

/** Целевой номер для «аналитических» агентов, когда номер главы неизвестен. */
const ALL_CHAPTERS_TARGET = 100000;


/**
 * Контекст книги для аналитических агентов. Передача номера анализируемой главы
 * исключает её из секции «предыдущие главы» — текст главы и так уходит отдельно,
 * дублирование больше не раздувает промпт.
 *
 * Если задан `focus` (план + текст главы), контекст собирается в режиме `focused`:
 * полностью идут только релевантные сущности, остальной мир — компактным индексом.
 */
export function analysisContext(
  book: Book,
  chapterNumber?: number,
  focus?: string,
  opts: { detailsCap?: number; indexBudget?: number } = {}
): string {
  const hasFocus = !!focus && focus.trim().length > 0;
  return getRelevantContext(book, chapterNumber ?? ALL_CHAPTERS_TARGET, {
    mode: hasFocus ? 'focused' : 'full',
    focusText: focus,
    // Профиль лора по агенту задаёт контракт (`stageContracts.loreCap`); не
    // задан — действует профиль режима сборки.
    detailsCap: opts.detailsCap,
    // Бюджет индекса — тоже контракт агента (`stageContracts.indexBudget`).
    indexBudget: opts.indexBudget,
  });
}

/** Текст фокуса аналитического агента: план главы + её текст. */
export function buildFocusText(book: Book, chapterNumber: number | undefined, chapterContent: string): string {
  const plan =
    chapterNumber !== undefined
      ? book.chapters.find(ch => ch.number === chapterNumber)?.plan || ''
      : '';
  return `${plan}\n${chapterContent || ''}`;
}
