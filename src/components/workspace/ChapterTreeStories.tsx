import React, { useState } from 'react';
import type { Book, Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { selectableRowClass } from '../ui/selection';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Badge } from '../ui/badge';
import { cn } from '@/lib/utils';
import { askConfirm } from '../../utils/confirmAction';
import { chapterVolume, formatVolume } from '../../utils/volumeCounters';
import type { CounterFormat } from '../../utils/volumeCounters';
import {
  canDragChapter,
  canMoveChapter,
  collectionProgress,
  resolveStories,
} from '../../utils/storyStructure';
import { showInfo } from '../../utils/toast';
import { StatusBadge } from './chapterTreeStatus';
import { RunMark } from './chapterTreeRunMarks';
import { getChapterStatus } from './chapterTreeStatusUtils';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { Check, ChevronRight, GripVertical, Layers, Plus, Trash2 } from 'lucide-react';

interface ChapterTreeStoriesProps {
  book: Book;
  activeChapterId: string | null;
  formats: CounterFormat[];
  onSelectChapter: (chapterId: string) => void;
}

/**
 * «Структура сборника»: рассказы как группы глав.
 *
 * Отдельного списка глав рассказа нет — границы рассказа задают смежные главы с
 * одним `storyId`, поэтому перетаскивание главы просто меняет соседей, а стор
 * (`reorderChapters`) удерживает смежность. Заголовок рассказа правится на месте:
 * название и тема живут в `book.stories`.
 */
export const ChapterTreeStories: React.FC<ChapterTreeStoriesProps> = ({
  book,
  activeChapterId,
  formats,
  onSelectChapter,
}) => {
  const { showAi } = useInterfaceMode();
  const addChapter = useBookStore(state => state.addChapter);
  const setActiveChapter = useBookStore(state => state.setActiveChapter);
  const deleteChapter = useBookStore(state => state.deleteChapter);
  const reorderChapters = useBookStore(state => state.reorderChapters);
  const addStory = useBookStore(state => state.addStory);
  const updateStory = useBookStore(state => state.updateStory);
  const deleteStory = useBookStore(state => state.deleteStory);

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ storyId: string; field: 'title' | 'theme' } | null>(
    null
  );
  const [draft, setDraft] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const stories = resolveStories(book);
  const progress = collectionProgress(book);

  const toggleCollapsed = (storyId: string) => {
    setCollapsedIds(prev => {
      const next = new Set(prev);
      if (next.has(storyId)) next.delete(storyId);
      else next.add(storyId);
      return next;
    });
  };

  const startEditing = (storyId: string, field: 'title' | 'theme', value: string) => {
    setEditing({ storyId, field });
    setDraft(value);
  };

  const commitEditing = () => {
    if (!editing) return;
    const patch = editing.field === 'title' ? { title: draft.trim() } : { theme: draft.trim() };
    if (editing.field === 'title' ? !draft.trim() : true) updateStory(editing.storyId, patch);
    setEditing(null);
    setDraft('');
  };

  const handleDrop = (toIndex: number) => {
    if (dragIndex !== null && dragIndex !== toIndex) {
      // Причину говорим словами: молчаливый отказ читался бы как поломка.
      if (canMoveChapter(book, dragIndex, toIndex)) reorderChapters(dragIndex, toIndex);
      else showInfo('Единственная глава рассказа: сначала добавьте вторую главу');
    }
    setDragIndex(null);
    setOverIndex(null);
  };

  const confirmDeleteChapter = async (chapter: Chapter) => {
    const name = chapter.title?.trim() || `Глава ${chapter.number}`;
    const confirmed = await askConfirm({
      title: `Удалить главу „${name}“?`,
      description: 'Текст, план и история версий этой главы будут удалены без возможности отмены.',
      confirmLabel: 'Удалить главу',
      danger: true,
    });
    if (confirmed) deleteChapter(chapter.id);
  };

  const confirmDeleteStory = async (storyId: string, title: string, chapterCount: number) => {
    const confirmed = await askConfirm({
      title: `Удалить рассказ «${title}»?`,
      description: `Вместе с рассказом исчезнут его главы (${chapterCount}) и их текст.`,
      confirmLabel: 'Удалить рассказ',
      danger: true,
    });
    if (confirmed) deleteStory(storyId);
  };

  /** Новая глава появляется в конкретном рассказе: активная глава задаёт рассказ. */
  const addChapterToStory = (firstChapterId: string | undefined) => {
    if (!firstChapterId) return;
    setActiveChapter(firstChapterId);
    addChapter();
  };

  return (
    <div className="relative space-y-2 pl-3" data-testid="chapter-tree-stories">
      <span className="absolute left-[13px] top-1 bottom-2 w-px bg-zinc-200/80 dark:bg-zinc-800" />

      <div className="relative pl-3">
        <div className="flex items-center gap-1.5 rounded-xl bg-zinc-50 px-2.5 py-1.5 text-2xs text-muted-foreground dark:bg-zinc-900/60 dark:text-muted-foreground">
          <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            Рассказов: {progress.storyCount} · написано {progress.writtenStories}
          </span>
          <span className="ml-auto tabular-nums">{progress.percent}%</span>
        </div>
      </div>

      {stories.map(story => {
        const collapsed = collapsedIds.has(story.id);
        const isEditingTitle = editing?.storyId === story.id && editing.field === 'title';
        const isEditingTheme = editing?.storyId === story.id && editing.field === 'theme';

        return (
          <div key={story.id} className="relative pl-3">
            <div className="group flex items-center gap-1 rounded-xl px-1.5 py-1.5 hover:bg-zinc-100/70 dark:hover:bg-zinc-900/70">
              <button
                onClick={() => toggleCollapsed(story.id)}
                aria-label={collapsed ? 'Развернуть рассказ' : 'Свернуть рассказ'}
                aria-expanded={!collapsed}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <ChevronRight
                  className={cn('h-3.5 w-3.5 transition-transform', !collapsed && 'rotate-90')}
                />
              </button>

              {isEditingTitle ? (
                <Input
                  autoFocus
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  onBlur={commitEditing}
                  onKeyDown={e => {
                    if (e.key === 'Enter') commitEditing();
                    if (e.key === 'Escape') setEditing(null);
                  }}
                  className="h-6 flex-1 rounded-lg text-xs"
                  data-testid="story-title-input"
                />
              ) : (
                <button
                  onClick={() => startEditing(story.id, 'title', story.title)}
                  title={story.theme || 'Название рассказа'}
                  data-testid={`story-title-${story.id}`}
                  className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-zinc-800 dark:text-zinc-100"
                >
                  {story.title}
                </button>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => startEditing(story.id, 'theme', story.theme || '')}
                    className="shrink-0 text-2xs text-muted-foreground hover:text-primary"
                    aria-label="Тема рассказа"
                  >
                    тема
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left" className="max-w-[220px] text-xs">
                  {isEditingTheme ? 'Введите тему' : story.theme || 'Тема не задана — нажмите'}
                </TooltipContent>
              </Tooltip>

              <span className="shrink-0 font-mono text-2xs text-muted-foreground tabular-nums">
                {story.chapters.filter(ch => (ch.content || '').trim().length > 0).length}/
                {story.chapters.length}
              </span>
              {story.written && (
                <Badge variant="success" size="sm" className="shrink-0 gap-0.5">
                  <Check className="h-2.5 w-2.5" /> написан
                </Badge>
              )}

              <button
                onClick={() => addChapterToStory(story.chapters[0]?.id)}
                aria-label="Добавить главу в рассказ"
                className="shrink-0 rounded p-0.5 text-zinc-300 opacity-0 transition-opacity hover:text-primary group-hover:opacity-100"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>

              {stories.length > 1 && (
                <button
                  onClick={() => {
                    void confirmDeleteStory(story.id, story.title, story.chapters.length);
                  }}
                  aria-label="Удалить рассказ"
                  className="shrink-0 rounded p-0.5 text-zinc-300 opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {isEditingTheme && (
              <div className="mb-1 ml-6 mr-1">
                <Textarea
                  autoFocus
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  onBlur={commitEditing}
                  onKeyDown={e => {
                    // Тема рассказа — длинный текст: Enter переносит строку,
                    // сохраняют явный Cmd/Ctrl+Enter или уход с поля.
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      commitEditing();
                    }
                    if (e.key === 'Escape') setEditing(null);
                  }}
                  placeholder="Тема рассказа (атмосфера, идея)"
                  aria-label="Тема рассказа"
                  rows={3}
                  className="w-full resize-y rounded-lg text-2xs"
                  data-testid="story-theme-input"
                />
                <p className="text-2xs leading-snug text-muted-foreground">
                  Enter — новая строка · Cmd/Ctrl+Enter — сохранить
                </p>
              </div>
            )}

            {!collapsed && (
              <div className="relative ml-3 space-y-1 border-l border-zinc-200/70 pl-2 dark:border-zinc-800">
                {story.chapters.map(chapter => {
                  const index = book.chapters.findIndex(ch => ch.id === chapter.id);
                  const isActive = chapter.id === activeChapterId;
                  const { status, worldPending } = getChapterStatus(chapter, book);
                  const showWorldPending = showAi && worldPending;
                  // Единственная глава рассказа не тащится: перенос оставил бы
                  // рассказ без глав. Причину пишем в подсказке, а не молчим.
                  const canDrag = canDragChapter(book, index);
                  const dragHint = canDrag
                    ? undefined
                    : 'Единственная глава рассказа: сначала добавьте вторую главу';
                  return (
                    <div key={chapter.id} className="relative">
                      {overIndex === index && dragIndex !== null && dragIndex !== index && (
                        <span className="absolute left-0 right-2 -top-0.5 h-0.5 rounded-full bg-primary" />
                      )}
                      <div
                        draggable={canDrag}
                        aria-disabled={!canDrag}
                        title={dragHint}
                        data-testid={`story-chapter-row-${chapter.id}`}
                        onDragStart={e => {
                          if (!canDrag) {
                            e.preventDefault();
                            showInfo('Единственная глава рассказа: сначала добавьте вторую главу');
                            return;
                          }
                          setDragIndex(index);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', String(index));
                        }}
                        onDragOver={e => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (overIndex !== index) setOverIndex(index);
                        }}
                        onDrop={e => {
                          e.preventDefault();
                          handleDrop(index);
                        }}
                        onDragEnd={() => {
                          setDragIndex(null);
                          setOverIndex(null);
                        }}
                        onClick={() => onSelectChapter(chapter.id)}
                        className={cn(
                          'group flex cursor-pointer items-center gap-1.5 py-1.5 pl-1 pr-1',
                          selectableRowClass(isActive),
                          dragIndex === index && 'opacity-50'
                        )}
                      >
                        <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100 dark:text-zinc-600" />
                        <span
                          className={cn(
                            'min-w-0 flex-1 truncate text-xs leading-snug',
                            isActive
                              ? 'font-semibold text-zinc-900 dark:text-zinc-100'
                              : 'font-medium text-zinc-600 dark:text-zinc-300'
                          )}
                          title={`${chapter.title || `Глава ${chapter.number}`} · ${formatVolume(
                            chapterVolume(chapter),
                            formats
                          )}`}
                        >
                          <span className="mr-1 text-muted-foreground tabular-nums">
                            {chapter.number}.
                          </span>
                          {chapter.title || `Глава ${chapter.number}`}
                        </span>
                        <RunMark chapterNumber={chapter.number} />
                        <StatusBadge status={status} worldPending={showWorldPending} />
                        {book.chapters.length > 1 && (
                          <button
                            onClick={e => {
                              e.stopPropagation();
                              void confirmDeleteChapter(chapter);
                            }}
                            aria-label="Удалить главу"
                            className="shrink-0 rounded p-0.5 text-zinc-300 opacity-0 transition-opacity hover:text-danger group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      <div className="relative pl-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => addStory()}
          data-testid="add-story"
          className="w-full gap-1.5 rounded-xl text-2xs"
        >
          <Plus className="h-3.5 w-3.5" /> Добавить рассказ
        </Button>
      </div>
    </div>
  );
};
