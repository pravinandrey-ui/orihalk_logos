import React, { useEffect, useState } from 'react';
import type { Book } from '../../../types/book';
import { useBookStore } from '../../../stores/useBookStore';
import { Textarea } from '../../ui/textarea';
import { Badge } from '../../ui/badge';
import { cn } from '@/lib/utils';
import { collectionProgress, resolveStories } from '../../../utils/storyStructure';
import { Check } from 'lucide-react';

interface CollectionFrameCardProps {
  book: Book;
}

/**
 * Карточка «Рамка сборника» в правой панели.
 *
 * Сборник не имеет движка финала книги, поэтому вместо «Арок и финала» панель
 * показывает общую рамку (тему и атмосферу, которые задают единство книги) и
 * список рассказов с переходом. Рамка правится на месте и пишется одной
 * записью книги через `updateCollectionFrame`.
 */
export const CollectionFrameCard: React.FC<CollectionFrameCardProps> = ({ book }) => {
  const updateCollectionFrame = useBookStore(state => state.updateCollectionFrame);
  const setActiveChapter = useBookStore(state => state.setActiveChapter);
  const activeChapterId = useBookStore(state => state.activeChapterId);

  const saved = book.collectionConfig?.canon ?? '';
  const [draft, setDraft] = useState(saved);
  const [savedFlash, setSavedFlash] = useState(false);

  // Книга переключилась — черновик берётся из её рамки.
  useEffect(() => {
    setDraft(saved);
  }, [book.id, saved]);

  const commit = () => {
    if (draft === saved) return;
    updateCollectionFrame(draft.trim());
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1500);
  };

  const stories = resolveStories(book);
  const progress = collectionProgress(book);

  return (
    <div className="space-y-3" data-testid="collection-frame">
      {/* Заголовок раздела живёт в панели; здесь остаётся только факт записи. */}
      {savedFlash && (
        <div className="flex items-center justify-end gap-1 text-2xs text-success">
          <Check className="h-3 w-3" /> сохранено
        </div>
      )}

      <Textarea
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        rows={4}
        placeholder="Общая тема, атмосфера и тон сборника. Рамка не диктует сюжет рассказа — она задаёт единство книги."
        data-testid="collection-frame-input"
        className="rounded-2xl text-xs leading-relaxed"
      />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-2xs text-muted-foreground">
          <span>Рассказы</span>
          <span className="tabular-nums">
            {progress.writtenStories}/{progress.storyCount} написано
          </span>
        </div>
        {stories.map((story, index) => {
          const firstChapterId = story.chapters[0]?.id;
          const isActiveStory = story.chapters.some(ch => ch.id === activeChapterId);
          return (
            <button
              key={story.id}
              type="button"
              disabled={!firstChapterId}
              onClick={() => firstChapterId && setActiveChapter(firstChapterId)}
              title={story.theme || undefined}
              className={cn(
                'flex w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition-colors disabled:opacity-60',
                isActiveStory
                  ? 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15'
                  : 'border-zinc-200/80 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300'
              )}
            >
              <span className="shrink-0 font-mono text-2xs text-muted-foreground tabular-nums">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 truncate">{story.title}</span>
              {story.written ? (
                <Badge variant="success" size="sm" className="shrink-0">
                  написан
                </Badge>
              ) : (
                <span className="shrink-0 font-mono text-2xs text-muted-foreground tabular-nums">
                  {story.chapters.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
