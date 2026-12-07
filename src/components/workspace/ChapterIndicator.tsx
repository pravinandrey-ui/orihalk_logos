import React, { useSyncExternalStore } from 'react';
import { AlertTriangle, Loader2, Save } from 'lucide-react';
import { Chapter } from '../../types/book';
import { useEditorStatusStore } from '../../stores/useEditorStatusStore';
import { useBookStore } from '../../stores/useBookStore';
import { storyPosition } from '../../utils/storyStructure';
import { getPersistError, subscribeMemoryCache } from '../../utils/storage/memoryCache';
import { cn } from '@/lib/utils';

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
 */
export const ChapterIndicator: React.FC<{ chapter: Chapter | undefined }> = ({ chapter }) => {
  // Чужая глава в сторе не подсвечивает индикатор: пока редактор не открылся,
  // «Сохранено» — верное состояние по умолчанию.
  const saveStatus = useEditorStatusStore(state =>
    state.chapterId === chapter?.id ? state.saveStatus : 'saved'
  );
  // Сборник показывает позицию внутри рассказа: «Рассказ 2 из 5 · глава 1 из 2».
  // У книги и рассказа структуры рассказов нет — индикатор остаётся прежним.
  const book = useBookStore(state => state.currentBook);
  const position = chapter ? storyPosition(book, chapter.number) : null;
  // Сбой записи (квота/недоступный диск): «Сохранено» при этом было бы ложью.
  const persistError = useSyncExternalStore(subscribeMemoryCache, getPersistError);

  if (!chapter) return null;

  const saving = saveStatus === 'saving';
  const failed = !saving && persistError != null;
  const label = failed ? 'Не сохранено' : saving ? 'Сохранение…' : 'Сохранено';
  const state = failed ? 'error' : saving ? 'saving' : 'saved';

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
