import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ADD, BIBLE, CLOSE, PANEL_LEFT, STRUCTURE } from '../icons/semantics';
import { cn } from '@/lib/utils';
import { useBookStore } from '../../stores/useBookStore';
import { isStoriesStructure } from '../../data/workTypes';
import { visibleContextSections, type ContextSectionId } from '../../data/contextSections';
import { useContextBadges } from '../../hooks/useContextBadges';
import { CONTEXT_SECTION_ICONS } from './context/sectionIcons';
import { RAIL_IDLE_BORDER, RAIL_SELECTED_CLASS } from '../ui/selection';
import {
  PANEL_HEADER_BTN,
  PANEL_HEADER_PADDING,
  PANEL_RAIL,
  RAIL_BTN,
  WORKSPACE_BOTTOM_ROW,
  WORKSPACE_TOP_ROW,
  WORKSPACE_TOP_ROW_BORDER,
} from './workspaceChrome';
import { ChapterTreeSidebar } from './ChapterTreeSidebar';
import { ContextPanel } from './ContextPanel';
import { ContextSectionHeading } from './context/ContextSectionHeading';
import { emitAppCommand } from '../../utils/commandBus';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import {
  clampWorkspaceSidebarWidth,
  getWorkspacePanelWidths,
  setWorkspaceSidebarWidth,
  WORKSPACE_SIDEBAR_WIDTH_MAX,
  WORKSPACE_SIDEBAR_WIDTH_MIN,
} from '../../utils/uiPrefs';

/** Что открыто в общей левой панели: дерево глав или раздел контекста. */
export type WorkspaceSidebarView = 'chapters' | ContextSectionId;

export interface WorkspaceSidebarProps {
  /** Активный раздел: им управляет страница, чтобы лист на телефоне открывался на нужном. */
  view: WorkspaceSidebarView;
  onViewChange: (view: WorkspaceSidebarView) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Закрыть лист на узком экране. В колонке не передаётся. */
  onClose?: () => void;
  onNavigate?: () => void;
}

/**
 * Общая левая панель рабочей зоны: один рейл разделов и одна колонка контента.
 *
 * ```
 * [Главы]      ┌ Структура книги ─────────────┐
 * [Замысел]    │  1. Пролог                  │
 * [Правки]     │  2. Маяк                    │
 * [План]       │                             │
 * [Идеи]       └ Глава            1 из 12   ┘
 * [Арки]
 * ```
 *
 * Зачем: раньше слева жило дерево глав, а справа — полоса значков контекста. Два
 * рейла делили экран и заставляли автора смотреть в две стороны за одним и тем же
 * «что сейчас открыто». Теперь «Главы» — такой же раздел, как «Замысел»: один
 * выбор, одна колонка, одна линия шапки и футера.
 *
 * Панель не исчезает: свёрнутая оставляет рейл 56px, как дерево глав раньше.
 * Клик по значку в свёрнутом виде раскрывает панель на этом разделе.
 */
export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  view,
  onViewChange,
  collapsed = false,
  onToggleCollapse,
  onClose,
  onNavigate,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  const activeChapterId = useBookStore(state => state.activeChapterId);

  const activeChapter = useMemo(() => {
    if (!currentBook) return null;
    return (
      currentBook.chapters.find(chapter => chapter.id === activeChapterId) ||
      currentBook.chapters[0] ||
      null
    );
  }, [currentBook, activeChapterId]);

  const [columnWidth, setColumnWidth] = useState(() => getWorkspacePanelWidths().sidebar);
  const resizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const canResize = !onClose && !collapsed;

  const commitWidth = (next: number) => {
    const clamped = clampWorkspaceSidebarWidth(next);
    setColumnWidth(clamped);
    setWorkspaceSidebarWidth(clamped);
    return clamped;
  };

  const onResizePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeRef.current = { startX: event.clientX, startWidth: columnWidth };
  };

  const onResizePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag) return;
    setColumnWidth(clampWorkspaceSidebarWidth(drag.startWidth + event.clientX - drag.startX));
  };

  const onResizePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = resizeRef.current;
    if (!drag) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    commitWidth(drag.startWidth + event.clientX - drag.startX);
  };

  const onResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      commitWidth(columnWidth - step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      commitWidth(columnWidth + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      commitWidth(WORKSPACE_SIDEBAR_WIDTH_MIN);
    } else if (event.key === 'End') {
      event.preventDefault();
      commitWidth(WORKSPACE_SIDEBAR_WIDTH_MAX);
    }
  };

  const { showAi } = useInterfaceMode();
  const contextSections = useMemo(
    () =>
      currentBook && activeChapter
        ? visibleContextSections(currentBook, activeChapter, { showAi, includeNotes: false })
        : [],
    [currentBook, activeChapter, showAi]
  );
  const activeContext = view === 'chapters' ? null : view;
  // Свёрнутая панель не показывает раздел: подсветка в рейле снимается, а клик
  // по значку разворачивает панель на этом же разделе.
  const panelOpen = !collapsed;
  const { badges, snapshots } = useContextBadges(currentBook, activeChapter, activeContext);

  // Раздел мог исчезнуть (например, замысел после применения структуры) —
  // возвращаемся к главам, а не показываем пустую колонку.
  useEffect(() => {
    if (view === 'chapters') return;
    if (contextSections.some(section => section.id === view)) return;
    onViewChange('chapters');
  }, [contextSections, onViewChange, view]);

  if (!currentBook || !activeChapter) {
    return (
      <div className="flex h-full w-full min-w-0 items-center justify-center p-8 text-center text-sm text-muted-foreground">
        Выберите главу, чтобы увидеть структуру и контекст.
      </div>
    );
  }

  const isChapters = view === 'chapters';
  const activeMeta = contextSections.find(section => section.id === view) ?? null;
  const title = isChapters
    ? isStoriesStructure(currentBook)
      ? 'Структура сборника'
      : 'Структура книги'
    : activeMeta?.label ?? 'Контекст главы';
  const chapterIndex = activeChapter.number;

  const selectView = (next: WorkspaceSidebarView) => {
    // В свёрнутом виде клик по значку разворачивает панель на этом разделе.
    // Клик по уже активному разделу (включая «Главы») сворачивает колонку до
    // рейла — одно правило для всех значков, без отдельного исключения. В
    // мобильном листе сворачивать некуда, поэтому тот же клик закрывает лист.
    if (collapsed) {
      onViewChange(next);
      onToggleCollapse?.();
      return;
    }
    if (view === next) {
      if (onToggleCollapse) onToggleCollapse();
      else onClose?.();
      return;
    }
    onViewChange(next);
  };

  const rail = (
    <div
      data-testid="context-rail"
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-950',
        PANEL_RAIL
      )}
    >
      <div
        className={cn(
          'flex shrink-0 items-center justify-center',
          WORKSPACE_TOP_ROW,
          WORKSPACE_TOP_ROW_BORDER
        )}
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Развернуть панель' : 'Свернуть панель'}
          title={collapsed ? 'Развернуть панель' : 'Свернуть панель'}
          data-testid={collapsed ? 'workspace-sidebar-expand' : 'chapter-tree-collapse'}
          className={cn(
            'flex items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
            PANEL_HEADER_BTN
          )}
        >
          <PANEL_LEFT className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-2 scrollbar-none">
        <button
          type="button"
          onClick={() => selectView('chapters')}
          aria-label="Главы"
          aria-pressed={isChapters && panelOpen}
          title="Главы"
          data-testid="workspace-rail-chapters"
          className={cn(
            'relative flex shrink-0 items-center justify-center rounded-xl transition-colors',
            RAIL_BTN,
            isChapters
              ? RAIL_SELECTED_CLASS
              : cn(
                  RAIL_IDLE_BORDER,
                  'text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                )
          )}
        >
          {isStoriesStructure(currentBook) ? <STRUCTURE className="h-4 w-4" /> : <BIBLE className="h-4 w-4" />}
        </button>

        <span className="my-1 h-px w-6 bg-zinc-200/80 dark:bg-zinc-800/80" />

        <div data-testid="context-rail-sections" className="flex w-full flex-col items-center gap-1">
        {contextSections.map(section => {
          const Icon = CONTEXT_SECTION_ICONS[section.id];
          const isActive = panelOpen && activeContext === section.id;
          const badge = badges[section.id] ?? 0;
          const note = snapshots?.[section.id]?.note;
          const title = note ? `${section.label} · ${note}` : section.label;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => selectView(section.id)}
              aria-label={section.label}
              aria-pressed={isActive}
              title={title}
              data-testid={`context-rail-${section.id}`}
              className={cn(
                'relative flex shrink-0 items-center justify-center rounded-xl transition-colors',
                RAIL_BTN,
                isActive
                  ? RAIL_SELECTED_CLASS
                  : cn(
                      RAIL_IDLE_BORDER,
                      badge > 0
                        ? 'bg-warning/10 text-warning hover:bg-warning/15 dark:bg-warning/15'
                        : 'text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                    )
              )}
            >
              <Icon className="h-4 w-4" />
              {badge > 0 && !isActive && (
                <span
                  data-testid={`context-rail-badge-${section.id}`}
                  className="absolute -right-0.5 -top-0.5 h-4 min-w-4 rounded-full bg-warning px-1 text-center text-2xs font-bold leading-4 tabular-nums text-warning-foreground"
                >
                  {badge > 9 ? '9+' : badge}
                </span>
              )}
            </button>
          );
        })}
        </div>
      </div>

      <div
        data-testid="workspace-rail-footer"
        className={cn(
          'flex w-full shrink-0 items-center justify-center border-t border-zinc-200/80 dark:border-zinc-800/80',
          WORKSPACE_BOTTOM_ROW
        )}
      >
        <span
          className="text-2xs tabular-nums text-muted-foreground"
          title={isChapters ? `Глав в книге: ${currentBook.chapters.length}` : `Глава ${activeChapter.number}`}
        >
          {isChapters ? currentBook.chapters.length : chapterIndex}
        </span>
      </div>
    </div>
  );

  return (
    <aside data-testid="workspace-sidebar" className="relative flex h-full min-w-0 shrink-0">
      {rail}
      {!collapsed && (
        <div
          data-testid="workspace-sidebar-column"
          style={{ width: columnWidth }}
          className="flex min-h-0 min-w-0 shrink-0 flex-col bg-white dark:bg-zinc-950"
        >
          <div
            data-testid={isChapters ? 'chapter-tree-header' : 'context-section-header'}
            className={cn(
              'flex shrink-0 items-center justify-between gap-2',
              PANEL_HEADER_PADDING,
              WORKSPACE_TOP_ROW,
              WORKSPACE_TOP_ROW_BORDER
            )}
          >
            {isChapters || !activeMeta ? (
              <span className="min-w-0 truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {title}
              </span>
            ) : (
              <ContextSectionHeading section={activeMeta} className="min-w-0 flex-1" />
            )}
            <div className="flex shrink-0 items-center gap-1">
              {isChapters && (
                <button
                  type="button"
                  onClick={() => useBookStore.getState().addChapter()}
                  aria-label="Добавить главу"
                  title="Добавить главу"
                  data-testid="chapter-tree-add"
                  className={cn(
                    'flex items-center justify-center rounded-xl border border-zinc-200 text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
                    PANEL_HEADER_BTN
                  )}
                >
                  <ADD className="h-4 w-4" />
                </button>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрыть"
                  data-testid="context-panel-close"
                  className={cn(
                    'flex items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100',
                    PANEL_HEADER_BTN
                  )}
                >
                  <CLOSE className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div
            data-testid={isChapters ? 'chapter-tree-column' : 'context-column'}
            className="flex min-h-0 flex-1 flex-col"
          >
            {isChapters ? (
              <>
                <ChapterTreeSidebar embedded onNavigate={onNavigate} />
                <div
                  data-testid="chapter-tree-footer"
                  className={cn(
                    'flex shrink-0 items-center justify-between gap-2 border-t border-zinc-200/80 px-5 text-2xs text-muted-foreground dark:border-zinc-800/80',
                    WORKSPACE_BOTTOM_ROW
                  )}
                >
                  <span className="shrink-0 whitespace-nowrap">Глава</span>
                  <span
                    data-testid="chapter-tree-position"
                    className="min-w-0 truncate font-semibold tabular-nums text-zinc-600 dark:text-zinc-300"
                  >
                    {activeChapter.number} из {currentBook.chapters.length}
                  </span>
                </div>
              </>
            ) : (
              <div data-testid="context-section-column" className="flex min-h-0 min-w-0 flex-1 flex-col">
                <ContextPanel
                  embedded
                  activeSection={activeContext}
                  onActiveSectionChange={next => onViewChange(next ?? 'chapters')}
                  onOpenFinale={() => emitAppCommand({ type: 'open-finale', step: 'mode' })}
                />
              </div>
            )}
          </div>
        </div>
      )}
      {canResize && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Изменить ширину левой панели"
          aria-valuemin={WORKSPACE_SIDEBAR_WIDTH_MIN}
          aria-valuemax={WORKSPACE_SIDEBAR_WIDTH_MAX}
          aria-valuenow={columnWidth}
          tabIndex={0}
          data-testid="workspace-sidebar-resizer"
          className="absolute inset-y-0 -right-1.5 z-20 w-3 cursor-col-resize touch-none bg-transparent transition-colors hover:bg-primary/20 focus:outline-none focus-visible:bg-primary/25"
          onPointerDown={onResizePointerDown}
          onPointerMove={onResizePointerMove}
          onPointerUp={onResizePointerUp}
          onPointerCancel={onResizePointerUp}
          onKeyDown={onResizeKeyDown}
        />
      )}
    </aside>
  );
};
