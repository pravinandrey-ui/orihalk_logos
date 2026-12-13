import { useEffect, useState } from 'react';
import type { Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { clearEditorDraft, readEditorDraft, type EditorDraft } from '../../utils/editorDrafts';
import { WARNING } from '../icons/semantics';

/**
 * Восстановление несохранённого текста открытой главы после сбоя.
 *
 * Черновик-щит пишет `ChapterEditor` (`utils/editorDrafts`), а решает автор:
 * баннер показывает только реально отличающийся текст и предлагает два исхода
 * — «Восстановить» (записать в главу со срезом истории) или «Удалить».
 * Совпадающий текст не показывается: черновик мог пережить успешную запись.
 *
 * Не модал: это состояние одной главы, а не вопрос, блокирующий работу.
 */
export function EditorDraftBanner({ bookId, chapter }: { bookId: string; chapter: Chapter }) {
  const [draft, setDraft] = useState<EditorDraft | null>(() =>
    readEditorDraft(bookId, chapter.id)
  );

  // Черновик живёт в хранилище, а не в React-состоянии: перечитываем при смене
  // главы/книги и после внешней записи текста.
  useEffect(() => {
    setDraft(readEditorDraft(bookId, chapter.id));
  }, [bookId, chapter.id, chapter.content]);

  // Пустой черновик не восстанавливаем: кнопка стёрла бы главу, а не вернула текст.
  const pendingText =
    draft && draft.text.trim().length > 0 && draft.text !== chapter.content ? draft.text : null;

  if (pendingText === null) return null;

  const restore = () => {
    useBookStore
      .getState()
      .updateChapterContent(
        chapter.id,
        pendingText,
        true,
        'Восстановлено после сбоя',
        undefined,
        undefined,
        undefined,
        'manual'
      );
    clearEditorDraft(bookId, chapter.id);
    setDraft(null);
  };

  const discard = () => {
    clearEditorDraft(bookId, chapter.id);
    setDraft(null);
  };

  return (
    <div
      data-testid="editor-draft-banner"
      role="status"
      className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-warning/30 bg-warning/10 px-3 py-1 text-2xs text-warning sm:px-4"
    >
      <WARNING className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        Найдена несохранённая версия главы {chapter.number}
      </span>
      <Button variant="outline" size="xs" onClick={restore}>
        Восстановить
      </Button>
      <Button variant="ghost" size="xs" onClick={discard}>
        Удалить
      </Button>
    </div>
  );
}
