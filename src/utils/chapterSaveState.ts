/**
 * Решение об индикаторе сохранения главы — чистая функция над двумя источниками.
 *
 * Редактор знает про свой debounce (600 мс), кэш — про отложенную запись и
 * сброс в драйвер. Один лишь редакторский «Сохранено» показывает успех слишком
 * рано, поэтому состояние складывается из обоих фактов. Ошибка перекрывает
 * остальные: повтор после сбоя не должен выглядеть успехом.
 */
import type { CacheWriteState } from './storage/memoryCache';

export type ChapterSaveState = 'saved' | 'saving' | 'error';

export const CHAPTER_SAVE_LABEL: Record<ChapterSaveState, string> = {
  saved: 'Сохранено',
  saving: 'Сохранение…',
  error: 'Не сохранено',
};

export function resolveChapterSaveState(
  editorStatus: 'saved' | 'saving',
  write: Pick<CacheWriteState, 'pending' | 'flushing' | 'error'>
): ChapterSaveState {
  if (write.error != null) return 'error';
  if (editorStatus === 'saving' || write.pending > 0 || write.flushing) return 'saving';
  return 'saved';
}
