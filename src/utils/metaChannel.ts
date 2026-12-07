/**
 * Канал служебного агента — один резолвер на всех.
 *
 * Служебные агенты (`chapterMeta`, `finalizer`, `finaleAuditor`,
 * `bibleCompactor`, `styleSecretary`, `coverArtist`) не являются этапами
 * пайплайна, поэтому `resolveAgentChannel` для них возвращает настройку по
 * умолчанию. Явный канал прогона (`generationConfig.channel`) при этом важнее:
 * автор сказал «весь прогон в чате» — и служебный вызов не должен молча уйти в API.
 *
 * **Приоритет один и тот же по всему приложению** (ARCHITECTURE §6):
 *
 * 1. сегмент сессии (`Пайплайн | API | Чат`) — сильнее всего, включая прогон и
 *    паузы служебных агентов;
 * 2. канал прогона книги (legacy) — уважается, если задан;
 * 3. настройка самого агента (для служебных — `defaultStageChannel`).
 *
 * Модуль чистый: без React и без записи в книгу. Сессионное значение приходит
 * аргументом — его читает вызывающий в момент решения
 * (`useManualChannelStore.getState().channel`), а не рендер.
 */
import type { Book } from '../types/book';
import type { GenerationChannel } from '../types/book';
import { resolveAgentChannel } from './pipelineResolve';

/** Канал служебного агента: сессия → канал прогона → настройка агента. */
export function resolveMetaChannel(
  book: Book | null | undefined,
  agentId: string,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  if (manualChannel === 'api' || manualChannel === 'external') return manualChannel;
  const runChannel = book?.generationConfig?.channel;
  if (runChannel === 'external') return 'external';
  if (runChannel === 'api') return 'api';
  return resolveAgentChannel(book, agentId, manualChannel);
}
