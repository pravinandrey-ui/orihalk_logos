/**
 * Подготовка главы к прогону: глава существует в книге, а Библия вобрала всё
 * написанное ранее.
 *
 * Обе проверки стоят перед каждой главой цикла, но к его шагам не относятся:
 * «нет главы» — ошибка подготовки, «Библия отстала» — предупреждение, которое
 * показывается статусом и не останавливает прогон.
 */
import type { Chapter, GenerationChannel } from '../types/book';
import { useBookStore } from '../stores/useBookStore';
import { BIBLE_NOT_UPDATED_MESSAGE } from '../utils/pipelineRunGuards';
import { ensureBibleActualizedForRun } from './continuousBibleGuard';

/**
 * Глава с этим номером: существующая или новая в конце книги.
 *
 * `bookId` — книга прогона: если открыта другая, главу не создаём, иначе
 * прогон дописал бы её в чужую книгу.
 */
export function ensureChapter(chapterNumber: number, bookId?: string): Chapter | null {
  const store = useBookStore.getState();
  if (bookId && store.currentBook?.id !== bookId) return null;
  const existing = store.currentBook?.chapters.find(ch => ch.number === chapterNumber);
  if (existing) return existing;
  return store.addChapter(`Глава ${chapterNumber}`);
}

/** Библия вобрала всё написанное ранее — иначе прогон идёт по устаревшему канону. */
export function ensureBibleActualized(
  runChannel: GenerationChannel,
  setStatusMessage: (text: string | null) => void,
  manualChannel?: GenerationChannel | null,
  onError?: (message: string) => void
): Promise<void> {
  return ensureBibleActualizedForRun(
    runChannel,
    () => setStatusMessage(BIBLE_NOT_UPDATED_MESSAGE),
    manualChannel,
    onError
  );
}
