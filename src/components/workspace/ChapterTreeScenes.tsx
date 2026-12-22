import React from 'react';
import type { Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { splitSceneSegments, scenePreview } from '../../utils/chapterScenes';
import { emitAppCommand } from '../../utils/commandBus';
import { versionsLabel } from '../../utils/pluralize';
import { ADD, HISTORY } from '../icons/semantics';

/** Свой MIME: отличает перенос сцены от перестановки глав и связей мира. */
export const SCENE_DRAG_MIME = 'application/x-orichalc-scene';

interface SceneDragPayload {
  type: 'scene';
  chapterId: string;
  fromIndex: number;
}

interface DropTarget {
  chapterId: string;
  index: number;
  element: HTMLElement;
  /** Строка главы: её сцены могут быть свёрнуты. */
  isChapterRow: boolean;
}

const ROW_HIGHLIGHT = ['ring-2', 'ring-primary/60', 'bg-primary/10', 'dark:bg-primary/15'];

/**
 * Один слушатель на все раскрытые главы: если зарегистрировать его в каждом
 * `ChapterTreeScenes`, дроп отработал бы столько раз, сколько глав раскрыто.
 */
let highlighted: HTMLElement | null = null;
let listenersCount = 0;

function clearSceneHighlight() {
  if (highlighted) {
    highlighted.classList.remove(...ROW_HIGHLIGHT);
    highlighted = null;
  }
}

function isSceneDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes(SCENE_DRAG_MIME);
}

function sceneCountOf(chapterId: string): number {
  const chapter = useBookStore.getState().currentBook?.chapters.find(item => item.id === chapterId);
  return chapter ? splitSceneSegments(chapter.content || '').length : 0;
}

/** Цель дропа: сцена, зона «в конец» или строка главы (включая свёрнутую). */
function resolveDropTarget(event: DragEvent): DropTarget | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  if (!target.closest('[data-testid="chapter-tree"]') && !target.closest('[data-scene-drop-chapter]')) {
    return null;
  }
  const sceneRow = target.closest<HTMLElement>('[data-scene-drop-chapter][data-scene-drop-index]');
  if (sceneRow) {
    const chapterId = sceneRow.dataset.sceneDropChapter;
    const index = Number(sceneRow.dataset.sceneDropIndex);
    if (!chapterId || !Number.isInteger(index)) return null;
    return { chapterId, index, element: sceneRow, isChapterRow: false };
  }
  const endRow = target.closest<HTMLElement>('[data-scene-drop-chapter][data-scene-drop-end]');
  if (endRow) {
    const chapterId = endRow.dataset.sceneDropChapter;
    if (!chapterId) return null;
    return { chapterId, index: sceneCountOf(chapterId), element: endRow, isChapterRow: false };
  }
  const chapterRow = target.closest<HTMLElement>('[data-scene-drop-chapter]');
  if (chapterRow) {
    const chapterId = chapterRow.dataset.sceneDropChapter;
    if (!chapterId) return null;
    // Верхняя половина строки — в начало главы, нижняя — в конец.
    const rect = chapterRow.getBoundingClientRect();
    const toStart = event.clientY < rect.top + rect.height / 2;
    return {
      chapterId,
      index: toStart ? 0 : sceneCountOf(chapterId),
      element: chapterRow,
      isChapterRow: true,
    };
  }
  return null;
}

function onSceneDragOver(event: DragEvent) {
  if (!isSceneDrag(event)) return;
  const target = resolveDropTarget(event);
  if (!target) return;
  // Перехватываем дроп до React-обработчика строки главы (перестановка глав).
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  if (target.isChapterRow) {
    if (highlighted !== target.element) {
      clearSceneHighlight();
      target.element.classList.add(...ROW_HIGHLIGHT);
      highlighted = target.element;
    }
  } else {
    clearSceneHighlight();
    target.element.classList.add(...ROW_HIGHLIGHT);
    highlighted = target.element;
  }
}

function onSceneDragLeave(event: DragEvent) {
  if (!isSceneDrag(event)) return;
  const next = event.relatedTarget;
  if (next instanceof Element && next.closest('[data-testid="chapter-tree"]')) return;
  clearSceneHighlight();
}

function onSceneDrop(event: DragEvent) {
  if (!isSceneDrag(event)) return;
  const target = resolveDropTarget(event);
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  clearSceneHighlight();
  const raw = event.dataTransfer?.getData(SCENE_DRAG_MIME);
  if (!raw) return;
  try {
    const payload = JSON.parse(raw) as SceneDragPayload;
    if (payload.type !== 'scene' || !payload.chapterId || !Number.isInteger(payload.fromIndex)) return;
    if (payload.chapterId === target.chapterId && payload.fromIndex === target.index) return;
    useBookStore.getState().moveScene(
      payload.chapterId,
      payload.fromIndex,
      target.chapterId,
      target.index
    );
  } catch {
    // Чужой формат перетаскивания игнорируем.
  }
}

function addDragListeners() {
  if (listenersCount++ > 0) return;
  document.addEventListener('dragover', onSceneDragOver, true);
  document.addEventListener('dragleave', onSceneDragLeave, true);
  document.addEventListener('drop', onSceneDrop, true);
  document.addEventListener('dragend', clearSceneHighlight, true);
}

function removeDragListeners() {
  listenersCount = Math.max(0, listenersCount - 1);
  if (listenersCount > 0) return;
  document.removeEventListener('dragover', onSceneDragOver, true);
  document.removeEventListener('dragleave', onSceneDragLeave, true);
  document.removeEventListener('drop', onSceneDrop, true);
  document.removeEventListener('dragend', clearSceneHighlight, true);
  clearSceneHighlight();
}

/**
 * Раскрытая глава в дереве: сцены и быстрый переход к версиям.
 *
 * Служебная сводка (объём, правки мира, дата) убрана — она отвечала на вопросы
 * администратора, а не автора. Здесь то, что нужно каждый день: список сцен
 * главы, добавление сцены и вход в историю версий.
 *
 * Сцены перетаскиваются внутри главы и между главами. Дроп принимают строки
 * сцен, зона «в конец» и строка главы в дереве — в том числе свёрнутой. Меню
 * «⋯» дублирует все движения с клавиатуры и на телефоне.
 */
export const ChapterTreeScenes: React.FC<{
  chapter: Chapter;
  onSelectChapter: (chapterId: string) => void;
}> = ({ chapter, onSelectChapter }) => {
  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  const moveScene = useBookStore(state => state.moveScene);
  const currentBook = useBookStore(state => state.currentBook);
  const segments = splitSceneSegments(chapter.content || '');
  const otherChapters = currentBook?.chapters.filter(item => item.id !== chapter.id) ?? [];
  const versions = chapter.historyCount ?? chapter.contentHistory?.length ?? 0;

  React.useEffect(() => {
    addDragListeners();
    return removeDragListeners;
  }, []);

  const addScene = (event: React.MouseEvent) => {
    event.stopPropagation();
    const next = `${chapter.content || ''}${chapter.content?.trim() ? '\n\n' : ''}* * *\n\n`;
    updateChapterContent(chapter.id, next, false, 'Добавлена сцена');
  };

  const focusScene = (event: React.MouseEvent, index: number) => {
    event.stopPropagation();
    onSelectChapter(chapter.id);
    const segment = segments[index];
    if (!segment) return;
    const firstLine = segment.text
      .split(/\r?\n/)
      .map(line => line.trim())
      .find(Boolean);
    if (firstLine) {
      window.setTimeout(() => {
        emitAppCommand({ type: 'focus-style-quote', quote: firstLine });
      }, 80);
    }
  };

  const openHistory = (event: React.MouseEvent) => {
    event.stopPropagation();
    onSelectChapter(chapter.id);
    window.setTimeout(() => {
      emitAppCommand({ type: 'open-chapter-history' });
    }, 40);
  };

  const startSceneDrag = (event: React.DragEvent, index: number) => {
    const raw = JSON.stringify({ type: 'scene', chapterId: chapter.id, fromIndex: index } as SceneDragPayload);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(SCENE_DRAG_MIME, raw);
    event.dataTransfer.setData('text/plain', raw);
  };

  const closeMenu = (target: EventTarget | null) => {
    if (target instanceof Element) {
      const details = target.closest('details');
      if (details) details.open = false;
    }
  };

  return (
    <div
      data-testid={`chapter-tree-details-${chapter.id}`}
      className="ml-5 mr-1 mt-1 space-y-1.5 rounded-xl bg-zinc-50 px-2.5 py-2 text-2xs text-muted-foreground dark:bg-zinc-900/60"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wider text-muted-foreground">
          Сцены
        </span>
        <button
          type="button"
          onClick={addScene}
          data-testid={`chapter-tree-add-scene-${chapter.id}`}
          className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 font-medium text-primary transition-colors hover:bg-primary/10"
        >
          <ADD className="h-3 w-3" />
          Сцена
        </button>
      </div>

      <ol className="space-y-0.5">
        {segments.map(segment => (
          <li
            key={segment.index}
            draggable
            onDragStart={event => startSceneDrag(event, segment.index)}
            data-scene-drop-chapter={chapter.id}
            data-scene-drop-index={segment.index}
            data-testid={`scene-drop-${chapter.id}-${segment.index}`}
            className="group flex items-center gap-1 rounded-lg transition-colors hover:bg-white dark:hover:bg-zinc-800"
          >
            <button
              type="button"
              onClick={event => focusScene(event, segment.index)}
              data-testid={`chapter-tree-scene-${chapter.id}-${segment.index}`}
              className="flex min-w-0 flex-1 items-baseline gap-1.5 rounded-lg px-1.5 py-1 text-left"
              title="Показать сцену в тексте"
            >
              <span className="shrink-0 font-semibold text-foreground/80">
                {segment.index + 1}.
              </span>
              <span className="min-w-0 truncate">{scenePreview(segment)}</span>
            </button>

            <details className="relative shrink-0" data-testid="scene-move-menu">
              <summary
                aria-label={`Действия со сценой ${segment.index + 1}: выше, ниже, в другую главу`}
                title="Переместить сцену"
                className="cursor-pointer list-none rounded px-1 text-muted-foreground hover:text-primary [&::-webkit-details-marker]:hidden"
              >
                ⋯
              </summary>
              <div className="absolute right-0 z-20 mt-1 max-h-80 w-64 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg scrollbar-soft">
                <button
                  type="button"
                  data-testid="scene-move-up"
                  disabled={segment.index === 0}
                  onClick={event => {
                    moveScene(chapter.id, segment.index, chapter.id, segment.index - 1);
                    closeMenu(event.currentTarget);
                  }}
                  className="block w-full rounded-lg px-2 py-1 text-left text-2xs hover:bg-muted disabled:opacity-30"
                >
                  Выше
                </button>
                <button
                  type="button"
                  data-testid="scene-move-down"
                  disabled={segment.index === segments.length - 1}
                  onClick={event => {
                    moveScene(chapter.id, segment.index, chapter.id, segment.index + 1);
                    closeMenu(event.currentTarget);
                  }}
                  className="block w-full rounded-lg px-2 py-1 text-left text-2xs hover:bg-muted disabled:opacity-30"
                >
                  Ниже
                </button>
                <button
                  type="button"
                  data-testid="scene-move-start"
                  disabled={segment.index === 0}
                  onClick={event => {
                    moveScene(chapter.id, segment.index, chapter.id, 0);
                    closeMenu(event.currentTarget);
                  }}
                  className="block w-full rounded-lg px-2 py-1 text-left text-2xs hover:bg-muted disabled:opacity-30"
                >
                  В начало главы
                </button>
                <button
                  type="button"
                  data-testid="scene-move-end"
                  disabled={segment.index === segments.length - 1}
                  onClick={event => {
                    moveScene(chapter.id, segment.index, chapter.id, segments.length);
                    closeMenu(event.currentTarget);
                  }}
                  className="block w-full rounded-lg px-2 py-1 text-left text-2xs hover:bg-muted disabled:opacity-30"
                >
                  В конец главы
                </button>
                {otherChapters.length > 0 && (
                  <div className="mt-1 border-t border-border pt-1">
                    <div className="px-2 pb-0.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                      В другую главу
                    </div>
                    {otherChapters.map(item => (
                      <div key={item.id} className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          data-testid={`scene-move-to-${item.id}-${segment.index}-start`}
                          onClick={event => {
                            moveScene(chapter.id, segment.index, item.id, 0);
                            closeMenu(event.currentTarget);
                          }}
                          className="block w-full rounded-lg px-2 py-1 text-left text-2xs hover:bg-muted"
                        >
                          {item.number}. {item.title || `Глава ${item.number}`} — в начало
                        </button>
                        <button
                          type="button"
                          data-testid={`scene-move-to-${item.id}-${segment.index}-end`}
                          onClick={event => {
                            moveScene(
                              chapter.id,
                              segment.index,
                              item.id,
                              splitSceneSegments(item.content || '').length
                            );
                            closeMenu(event.currentTarget);
                          }}
                          className="block w-full rounded-lg px-2 py-1 text-left text-2xs hover:bg-muted"
                        >
                          {item.number}. {item.title || `Глава ${item.number}`} — в конец
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          </li>
        ))}
      </ol>

      <div
        data-scene-drop-chapter={chapter.id}
        data-scene-drop-end="true"
        data-testid={`scene-drop-${chapter.id}-end`}
        aria-label="Переместить сцену в конец главы"
        className="mt-0.5 rounded-lg border border-dashed border-border/70 px-1.5 py-1 text-center text-2xs text-muted-foreground"
      >
        в конец главы
      </div>

      <div className="border-t border-zinc-200/70 pt-1.5 dark:border-zinc-800">
        <button
          type="button"
          onClick={openHistory}
          data-testid={`chapter-tree-history-${chapter.id}`}
          className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 font-medium text-muted-foreground transition-colors hover:bg-white hover:text-primary dark:hover:bg-zinc-800"
        >
          <HISTORY className="h-3.5 w-3.5" />
          Версии · {versionsLabel(versions)}
        </button>
      </div>
    </div>
  );
};
