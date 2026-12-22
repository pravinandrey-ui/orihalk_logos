import React, { useEffect, useState } from 'react';
import type { Book, Chapter } from '../../../types/book';
import { useBookStore } from '../../../stores/useBookStore';
import { scenePreview, splitSceneSegments } from '../../../utils/chapterScenes';
import { Button } from '../../ui/button';
import { emitAppCommand } from '../../../utils/commandBus';
import { ADD } from '../../icons/semantics';
import { SceneVariantsDialog } from '../SceneVariantsDialog';

/** Точка зрения сцены: пустое значение наследует POV главы, затем книги. */
export const ScenePovSelect: React.FC<{
  book: Book;
  chapter: Chapter;
  sceneIndex: number;
  testId?: string;
}> = ({ book, chapter, sceneIndex, testId }) => {
  const setScenePov = useBookStore(state => state.setScenePov);
  const value = chapter.scenePovs?.[sceneIndex] ?? '';
  const inherited = chapter.pov?.trim() || book.canon?.pov?.trim() || 'третье лицо';
  const names = new Set<string>((book.entities?.characters ?? []).map(person => person.name));
  if (value) names.add(value);

  return (
    <label className="flex min-w-0 flex-col gap-1 text-2xs text-muted-foreground">
      <span className="shrink-0">Точка зрения</span>
      <select
        value={value}
        onChange={event => setScenePov(chapter.id, sceneIndex, event.target.value || null)}
        data-testid={testId}
        className="w-full min-w-0 rounded-lg border border-border bg-background px-1.5 py-1 text-2xs text-foreground"
        aria-label={`Точка зрения сцены ${sceneIndex + 1}`}
      >
        <option value="">как в главе ({inherited})</option>
        {[...names].map(name => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
};

/**
 * Раздел «Сцены»: список сцен главы по разрывам `* * *`, переход к сцене,
 * объединение со следующей и POV конкретной сцены. Текст не дублируется —
 * сцены читаются из `Chapter.content`.
 */
export const SceneListSection: React.FC<{ book: Book; chapter: Chapter }> = ({
  book,
  chapter,
}) => {
  const mergeSceneWithNext = useBookStore(state => state.mergeSceneWithNext);
  const setBookPov = useBookStore(state => state.setBookPov);
  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  const segments = splitSceneSegments(chapter.content || '');
  const [variantsScene, setVariantsScene] = useState<number | null>(null);
  useEffect(() => {
    setVariantsScene(null);
  }, [chapter.id]);

  const bookPov = book.canon?.pov?.trim() ?? '';
  const bookNames = new Set<string>((book.entities?.characters ?? []).map(person => person.name));
  if (bookPov) bookNames.add(bookPov);

  const addScene = () => {
    const next = `${chapter.content || ''}${chapter.content?.trim() ? '\n\n' : ''}* * *\n\n`;
    updateChapterContent(chapter.id, next, false, 'Добавлена сцена');
  };

  const focusScene = (sceneIndex: number) => {
    const segment = segments[sceneIndex];
    if (!segment) return;
    const firstLine = segment.text
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(Boolean);
    if (firstLine) {
      emitAppCommand({ type: 'focus-style-quote', quote: firstLine });
    }
  };

  return (
    <div className="space-y-3" data-testid="scenes-section">
      <p className="text-2xs leading-relaxed text-muted-foreground">
        Сцена — часть главы до или после строки <code>* * *</code>. Чтобы начать новую сцену
        с нужного места, выделите фрагмент в тексте и выберите «Начать сцену здесь» в меню
        по правой кнопке.
      </p>

      <label className="flex min-w-0 flex-col gap-1 rounded-xl bg-zinc-50 px-2.5 py-2 text-2xs text-muted-foreground dark:bg-zinc-800/40">
        <span className="shrink-0">Точка зрения книги</span>
        <select
          value={bookPov}
          onChange={event => setBookPov(event.target.value || null)}
          data-testid="book-pov"
          className="w-full min-w-0 rounded-lg border border-border bg-background px-1.5 py-1 text-2xs text-foreground"
          aria-label="Точка зрения произведения"
        >
          <option value="">не задана (третье лицо)</option>
          {[...bookNames].map(name => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
      </label>

      <ol className="space-y-2">
        {segments.map(segment => (
          <li
            key={segment.index}
            className="rounded-xl border border-zinc-200/80 bg-background p-2.5 dark:border-zinc-800"
            data-testid={`scene-row-${segment.index}`}
          >
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => focusScene(segment.index)}
                className="min-w-0 flex-1 text-left"
                title="Показать начало сцены в тексте"
              >
                <span className="block text-2xs font-semibold text-muted-foreground">
                  Сцена {segment.index + 1}
                </span>
                <span className="mt-0.5 block break-words text-xs text-foreground">
                  {scenePreview(segment)}
                </span>
              </button>
              {segment.breakAfter && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => mergeSceneWithNext(chapter.id, segment.index)}
                  className="h-7 shrink-0 gap-1 rounded-lg px-2 text-2xs"
                  data-testid={`scene-merge-${segment.index}`}
                  title="Объединить со следующей сценой"
                >
                  Объединить
                </Button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <ScenePovSelect
                  book={book}
                  chapter={chapter}
                  sceneIndex={segment.index}
                  testId={`scene-pov-${segment.index}`}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setVariantsScene(segment.index)}
                className="h-8 shrink-0 rounded-lg px-2 text-2xs"
                data-testid={`scene-variants-${segment.index}`}
              >
                Варианты
                {(chapter.sceneVariants?.[segment.index]?.length ?? 0) > 0
                  ? ` (${chapter.sceneVariants?.[segment.index]?.length})`
                  : ''}
              </Button>
            </div>
          </li>
        ))}
      </ol>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={addScene}
        className="w-full gap-1.5 rounded-xl text-xs"
        data-testid="scene-add"
      >
        <ADD className="h-3.5 w-3.5" /> Добавить сцену в конец главы
      </Button>
      <SceneVariantsDialog
        open={variantsScene !== null}
        onOpenChange={open => {
          if (!open) setVariantsScene(null);
        }}
        chapterId={chapter.id}
        sceneIndex={variantsScene ?? 0}
      />
    </div>
  );
};
