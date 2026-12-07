/**
 * Расход по книге — чистый слой агрегата `byBook` из `useApiStatsStore`.
 *
 * Журнал вызовов ограничен 30 записями, поэтому суммы по книге из него не
 * посчитать: агрегат живёт отдельно и обновляется в момент вызова. Здесь только
 * типы и арифметика, без стора и React, — поэтому правила закреплены тестами.
 *
 * Вызовы без метки книги (всё, что было до появления `bookId`) в `byBook` не
 * попадают вовсе: агрегат остаётся честным, а карточка отдельной строкой
 * говорит, сколько вызовов привязать не удалось.
 */

export interface BookSpend {
  /** Вызовы API по этой книге. */
  requests: number;
  /** Этапы, выполненные во внешних чатах (мимо API). */
  externalRequests: number;
  /** Неудачные вызовы API (для честной оговорки в «Ограничениях»). */
  failedRequests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Токены, попавшие в кэш провайдера. */
  cachedPromptTokens: number;
  /** Токены, не ушедшие в API: кэш провайдера + внешние чаты. */
  savedTokens: number;
  /** Время последнего вызова (0 — вызовов не было). */
  lastAt: number;
}

/** Пустой агрегат книги: то же, что «книга ещё не тратила». */
export function emptyBookSpend(): BookSpend {
  return {
    requests: 0,
    externalRequests: 0,
    failedRequests: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    cachedPromptTokens: 0,
    savedTokens: 0,
    lastAt: 0,
  };
}

/** Приращение агрегата за один вызов: всё опционально, кроме времени. */
export interface SpendDelta {
  requests?: number;
  externalRequests?: number;
  failedRequests?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cachedPromptTokens?: number;
  savedTokens?: number;
  /** Время вызова; без него берётся текущее. */
  at?: number;
}

function num(value: number | undefined): number {
  return Number.isFinite(value) ? Math.max(0, value as number) : 0;
}

/** Складывает приращение с агрегатом. Никогда не мутирует вход. */
export function addSpend(current: BookSpend | undefined, delta: SpendDelta): BookSpend {
  const base = current ?? emptyBookSpend();
  return {
    requests: base.requests + num(delta.requests),
    externalRequests: base.externalRequests + num(delta.externalRequests),
    failedRequests: base.failedRequests + num(delta.failedRequests),
    promptTokens: base.promptTokens + num(delta.promptTokens),
    completionTokens: base.completionTokens + num(delta.completionTokens),
    totalTokens: base.totalTokens + num(delta.totalTokens),
    cachedPromptTokens: base.cachedPromptTokens + num(delta.cachedPromptTokens),
    savedTokens: base.savedTokens + num(delta.savedTokens),
    lastAt: Math.max(base.lastAt, delta.at ?? Date.now()),
  };
}

/**
 * Единственная точка записи агрегата `byBook`: стор не собирает спреды руками.
 * Без `bookId` (вызов до появления метки книги) возвращается тот же объект —
 * пустых записей в агрегате не появляется.
 */
export function withBookSpend(
  byBook: Record<string, BookSpend>,
  bookId: string | null | undefined,
  delta: SpendDelta
): Record<string, BookSpend> {
  if (!bookId) return byBook;
  return { ...byBook, [bookId]: addSpend(byBook[bookId], delta) };
}

/** Агрегат книги или пустой: без книги/записи карточка показывает нули. */
export function readBookSpend(
  byBook: Record<string, BookSpend> | undefined,
  bookId: string | null | undefined
): BookSpend {
  if (!bookId || !byBook) return emptyBookSpend();
  return byBook[bookId] ?? emptyBookSpend();
}

/** Сколько запросов API привязано к книгам прямо сейчас. */
export function sumBookRequests(byBook: Record<string, BookSpend> | undefined): number {
  if (!byBook) return 0;
  return Object.values(byBook).reduce((sum, spend) => sum + (spend?.requests ?? 0), 0);
}

/**
 * Вызовы без привязки к книге: общий счётчик минус привязанные. Никогда не
 * отрицательный — при импорте старых агрегатов сумма может разойтись.
 */
export function untaggedRequests(
  totalRequests: number,
  byBook: Record<string, BookSpend> | undefined
): number {
  return Math.max(0, Math.round(totalRequests || 0) - sumBookRequests(byBook));
}
