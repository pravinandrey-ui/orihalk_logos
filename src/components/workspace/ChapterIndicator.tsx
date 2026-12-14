import React, { useSyncExternalStore } from 'react';
import { AlertTriangle, Loader2, Save } from 'lucide-react';
import { Chapter } from '../../types/book';
import { useEditorStatusStore } from '../../stores/useEditorStatusStore';
import { useBookStore } from '../../stores/useBookStore';
import { storyPosition } from '../../utils/storyStructure';
import { getCacheWriteState, subscribeMemoryCache } from '../../utils/storage/memoryCache';
import type { CacheWriteState } from '../../utils/storage/memoryCache';
import { cn } from '@/lib/utils';

export type ChapterSaveState = 'saved' | 'saving' | 'error';

const SAVE_LABEL: Record<ChapterSaveState, string> = {
  saved: 'Сохранено',
  saving: 'Сохранение…',
  error: 'Не сохранено',
};

/**
 * Статус индикатора — не только слово редактора.
 *
 * Редактор снимает свой debounce (600 мс) и помечает главу «Сохранено» сразу
 * после записи в стор, а запись рукописи в драйвер ещё отложена (500 мс) либо
 * уже идёт: сброс снимает очередь до подтверждения. Пока есть отложенные
 * записи или сброс в полёте, «Сохранено» было бы ложью.
 *
 * Ошибка перекрывает оба других признака: повтор после сбоя не должен
 * выглядеть успехом, даже если редактор уже начал новую правку.
 *
 * Функция живёт рядом с индикатором и экспортируется только для точечного
 * теста: отдельный модуль ради одного решения был бы лишним.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function resolveChapterSaveState(
  editorStatus: 'saved' | 'saving',
  write: Pick<CacheWriteState, 'pending' | 'flushing' | 'error'>
): ChapterSaveState {
  if (write.error != null) return 'error';
  if (editorStatus === 'saving' || write.pending > 0 || write.flushing) return 'saving';
  return 'saved';
}

/**
 * Левая зона верхней строки: «Глава N» и статус автосохранения.
 *
 * Названия главы здесь нет — оно живёт в самом редакторе (`ChapterTitleField`),
 * иначе один факт читался бы в двух местах. Статус приходит из
 * `useEditorStatusStore`: писать его может только редактор, который знает про
 * debounce.
 *
 * Статус — иконка в слоте фиксированного размера (`h-6 w-6`), а не текст:
 * «Сохранено» и «Сохранение…» разной ширины, и от этого на 12px сдвигались
 * чипсы пайплайна. Теперь меняется только пиктограмма, тексты остаются
 * доступными через `aria-label`/`title`, а тесты читают `data-save-state`.
 *
 * Статус складывается из двух источников: редактор знает про свой debounce,
 * кэш — про отложенную запись и сброс в драйвер. Один лишь редакторский
 * «Сохранено» показывает успех слишком рано.
 */
export const ChapterIndicator: React.FC<{ chapter: Chapter | undefined }> = ({ chapter }) => {
  // Чужая глава в сторе не подсвечивает индикатор: пока редактор не открылся,
  // его статус нейтрален, а решение принимает кэш.
  const saveStatus = useEditorStatusStore(state =>
    state.chapterId === chapter?.id ? state.saveStatus : 'saved'
  );
  // Сборник показывает позицию внутри рассказа: «Рассказ 2 из 5 · глава 1 из 2».
  // У книги и рассказа структуры рассказов нет — индикатор остаётся прежним.
  const book = useBookStore(state => state.currentBook);
  const position = chapter ? storyPosition(book, chapter.number) : null;
  // Отложенная запись, сброс в полёте и ошибка живут в кэше; один снимок на
  // все три признака не даёт индикатору разойтись с хранилищем.
  const writeState = useSyncExternalStore(
    subscribeMemoryCache,
    getCacheWriteState,
    getCacheWriteState
  );

  if (!chapter) return null;

  const state = resolveChapterSaveState(saveStatus, writeState);
  const label = SAVE_LABEL[state];
  const saving = state === 'saving';
  const failed = state === 'error';

  return (
    <div
      data-testid="chapter-indicator"
      className="flex min-w-0 items-center gap-1.5"
      title={chapter.title || `Глава ${chapter.number}`}
    >
      <span
        className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-zinc-800 phone:max-w-[6.5rem] phone:truncate dark:text-zinc-100"
        data-testid="chapter-indicator-position"
      >
        {position
          ? `Рассказ ${position.storyIndex} из ${position.storyCount} · глава ${position.chapterIndex} из ${position.chapterCount}`
          : `Глава ${chapter.number}`}
      </span>
      {/* Телефон: та же информация, но точкой 6px — 24px-слот статуса на 390px
          отбирал место у чипсов. Подпись остаётся в aria-label. */}
      <span
        aria-hidden
        data-save-state-dot={state}
        title={label}
        className={cn(
          'hidden phone:block h-1.5 w-1.5 shrink-0 rounded-full',
          failed ? 'bg-danger' : saving ? 'bg-warning' : 'bg-success'
        )}
      />
      <span
        role="status"
        aria-label={label}
        title={label}
        data-save-state={state}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center phone:hidden"
      >
        {failed ? (
          <AlertTriangle className="h-3.5 w-3.5 text-danger" />
        ) : saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-warning" />
        ) : (
          <Save className="h-3.5 w-3.5 text-success" />
        )}
      </span>
    </div>
  );
};
