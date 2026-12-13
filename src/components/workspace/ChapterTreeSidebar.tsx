import React, { useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { focusRingClass, selectableRowClass } from '../ui/selection';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { chapterVolume, formatVolume } from '../../utils/volumeCounters';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import { cn } from '@/lib/utils';
import { askConfirm } from '../../utils/confirmAction';
import {
  PANEL_HEADER_BTN,
  PANEL_HEADER_PADDING,
  WORKSPACE_TOP_ROW,
  WORKSPACE_TOP_ROW_BORDER,
} from './workspaceChrome';
import { ChapterTreeRail } from './ChapterTreeRail';
import { BookTargetChapters } from './BookTargetChapters';
import { ChapterTreeStories } from './ChapterTreeStories';
import { ChapterRowActions } from './chapterTreeRowActions';
import { chapterBranchMarks, countBranchChapters } from './chapterTreeBranches';
import { BranchPill } from './narrative/BranchPill';
import { isStoriesStructure } from '../../data/workTypes';
import { StatusBadge } from './chapterTreeStatus';
import { RunMark } from './chapterTreeRunMarks';
import { getChapterStatus } from './chapterTreeStatusUtils';
import { Button } from '../ui/button';
import { formatAbsoluteDateTime, formatRelativeTime } from '../../utils/time';
import { changesLabel, versionsLabel } from '../../utils/pluralize';
import {
  Plus,
  Trash2,
  FileText,
  ChevronRight,
  GripVertical,
  BookOpen,
  Globe2,
  Clock,
  History,
  AlertTriangle,
  PanelLeftClose,
  X,
} from 'lucide-react';

interface ChapterTreeSidebarProps {
  /** Вызывается при выборе главы (чтобы закрыть мобильный drawer). */
  onNavigate?: () => void;
  /** Свёрнутый режим: только иконки (слайд-бар). */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /**
   * Закрыть мобильный лист. В листе встроенного крестика `SheetContent` нет
   * (`hideClose`), поэтому «✕» стоит здесь — в одном ряду с «＋», как в правой
   * панели. На десктопе проп не передаётся: там закрывать нечего.
   */
  onClose?: () => void;
  /**
   * Встроен в общую левую панель: шапку и футер рисует `WorkspaceSidebar`,
   * поэтому здесь остаётся только прокручиваемое дерево.
   */
  embedded?: boolean;
}

/**
 * Левая колонка рабочей зоны — «Структура книги».
 *
 * Один термин на сущность: панель называется «Структура книги» и в шапке, и в
 * мобильном sheet, и в `aria-label` кнопки шапки; кнопка добавления — «Добавить
 * главу». Свёрнутый вид и статусы глав живут в отдельных модулях
 * (`ChapterTreeRail`, `chapterTreeStatus`) — файл держится в бюджете 400 строк.
 */
const ChapterTreeSidebarComponent: React.FC<ChapterTreeSidebarProps> = ({
  onNavigate,
  collapsed = false,
  onToggleCollapse,
  onClose,
  embedded = false,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  const activeChapterId = useBookStore(state => state.activeChapterId);
  const setActiveChapter = useBookStore(state => state.setActiveChapter);
  const addChapter = useBookStore(state => state.addChapter);
  const deleteChapter = useBookStore(state => state.deleteChapter);
  const reorderChapters = useBookStore(state => state.reorderChapters);
  // Настройка счётчиков одна на приложение — футер редактора, дерево и аналитика
  // показывают одну и ту же комбинацию.
  const formats = useVolumePrefsStore(state => state.formats);

  const [bookExpanded, setBookExpanded] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  if (!currentBook) return null;

  const chapters = currentBook.chapters;
  // Сборник показывает рассказы как группы глав; у книги и рассказа дерево плоское.
  const isStories = isStoriesStructure(currentBook);
  // Группировка веток: у книги без `branches` карта пуста, дерево прежнее.
  const branchMarks = chapterBranchMarks(chapters, currentBook.branches);

  const selectChapter = (chapterId: string) => {
    setActiveChapter(chapterId);
    onNavigate?.();
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDrop = (toIndex: number) => {
    if (dragIndex !== null && dragIndex !== toIndex) {
      reorderChapters(dragIndex, toIndex);
    }
    setDragIndex(null);
    setOverIndex(null);
  };

  /** Подтверждение удаления: имя главы — из названия, иначе «Глава N». */
  const confirmDeleteChapter = async (chapterId: string, number: number, title: string) => {
    const name = title?.trim() || `Глава ${number}`;
    const confirmed = await askConfirm({
      title: `Удалить главу „${name}“?`,
      description: 'Текст, план и история версий этой главы будут удалены без возможности отмены.',
      confirmLabel: 'Удалить главу',
      danger: true,
    });
    if (confirmed) deleteChapter(chapterId);
  };

  // Свёрнутый слайд-бар: только иконки
  if (collapsed) {
    return (
      <ChapterTreeRail
        book={currentBook}
        activeChapterId={activeChapterId}
        formats={formats}
        onSelectChapter={selectChapter}
        onAddChapter={() => addChapter()}
        onExpand={onToggleCollapse}
      />
    );
  }

  return (
    <aside
      data-testid="chapter-tree"
      className={cn(
        'flex h-full w-full flex-col bg-white dark:bg-zinc-950',
        !embedded && 'lg:border-r lg:border-zinc-200/80 dark:lg:border-zinc-800/80'
      )}
    >
      {/* Заголовок панели: высота — общий инвариант рабочей зоны
          (`WORKSPACE_TOP_ROW`), чтобы `border-b` продолжал линию под `ActionBar`
          и табами правой панели. В общей панели шапку рисует `WorkspaceSidebar`. */}
      {!embedded && (
      <div
        data-testid="chapter-tree-header"
        className={cn(
          'flex shrink-0 items-center justify-between gap-2',
          // Тот же горизонтальный отступ, что у `ActionBar` и шапки контекста:
          // три шапки на одной линии 48px начинают содержимое с одной точки.
          PANEL_HEADER_PADDING,
          WORKSPACE_TOP_ROW,
          WORKSPACE_TOP_ROW_BORDER
        )}
      >
        <span className="min-w-0 truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {isStories ? 'Структура сборника' : 'Структура книги'}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {/* Второе действие шапки: primary на экране — CTA в `ActionBar`.
              Иконка без текста: подпись «Добавить главу» не влезает рядом с
              названием панели на 256px, поэтому она живёт в aria-label и тултипе. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-xs"
                onClick={() => addChapter()}
                aria-label="Добавить главу"
                data-testid="chapter-tree-add"
                // 28px — одна высота с чипсами строки действий (на тач 32px).
                className={cn('rounded-xl', PANEL_HEADER_BTN)}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Добавить главу
            </TooltipContent>
          </Tooltip>

          {onToggleCollapse && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={onToggleCollapse}
                  aria-label="Свернуть"
                  data-testid="chapter-tree-collapse"
                  className={cn(
                    'rounded-xl text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800',
                    PANEL_HEADER_BTN
                  )}
                >
                  <PanelLeftClose className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Свернуть
              </TooltipContent>
            </Tooltip>
          )}

          {/* Лист на телефоне: «✕» в том же ряду, что «＋» — встроенного крестика
              `SheetContent` здесь нет (`hideClose`), иначе два «X» совпадали бы
              по месту с кнопкой «＋». */}
          {onClose && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onClose}
              aria-label="Закрыть"
              data-testid="chapter-tree-close"
              className={cn(
                'rounded-xl text-muted-foreground hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800',
                PANEL_HEADER_BTN
              )}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
      )}

      {/* Дерево */}
      <div className="flex-1 overflow-y-auto px-2 pb-4 scrollbar-soft">
        {/* Корень: книга. Раскрытие и цель по главам — два разных действия,
            поэтому строка не одна кнопка: инлайн-инпут внутри `<button>` был бы
            невалидной вложенностью. */}
        <div
          data-testid="chapter-tree-root"
          className="flex w-full items-center gap-1 rounded-xl px-2 py-2 hover:bg-zinc-100/70 dark:hover:bg-zinc-900/70"
        >
          <button
            type="button"
            onClick={() => setBookExpanded(v => !v)}
            className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left"
          >
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform',
                bookExpanded && 'rotate-90'
              )}
            />
            <BookOpen className="h-4 w-4 shrink-0 text-primary" />
            <span className="truncate text-sm font-semibold text-zinc-800 dark:text-zinc-100">
              {currentBook.title}
            </span>
          </button>
          {/* «N из M»: факт против цели книги — расхождение видно сразу. */}
          <BookTargetChapters count={chapters.length} />
        </div>

        {bookExpanded && isStories && (
          <ChapterTreeStories
            book={currentBook}
            activeChapterId={activeChapterId}
            formats={formats}
            onSelectChapter={selectChapter}
          />
        )}

        {bookExpanded && !isStories && (
          // Один ритм у всего списка: 4px (`gap-1`) и над первой главой, и между
          // главами. В Tailwind 4 `space-y-*` даёт отступ снизу, а не сверху,
          // поэтому абсолютная направляющая больше не создаёт отступ первой
          // главе — верхний ритм задаёт `pt-1`. `flex flex-col` держит тот же
          // шаг и не зависит от порядка селекторов `space-y`.
          <div className="relative flex flex-col gap-1 pl-3 pt-1">
            {/* Вертикальная направляющая дерева */}
            <span className="absolute left-[13px] top-1 bottom-2 w-px bg-zinc-200/80 dark:bg-zinc-800" />

            {chapters.map((ch, index) => {
              const isActive = ch.id === activeChapterId;
              const isExpanded = expandedIds.has(ch.id);
              const { status, worldPending } = getChapterStatus(ch, currentBook);
              const worldChanges = ch.entitiesChanged?.length || 0;
              const worldRejected = ch.worldRejected?.length || 0;
              const branchMark = branchMarks.get(ch.id);

              return (
                <div key={ch.id} className="relative pl-3">
                  {/* Пилюля ветки над первой главой группы: вариант — линия, а
                      не «ещё одна глава подряд». */}
                  {branchMark?.isFirst && (
                    <BranchPill
                      branch={branchMark.branch}
                      count={countBranchChapters(chapters, branchMark.branch.id)}
                      className="mb-1 ml-6"
                    />
                  )}
                  {overIndex === index && dragIndex !== null && dragIndex !== index && (
                    <span className="absolute left-3 right-2 -top-0.5 h-0.5 rounded-full bg-primary" />
                  )}

                  <div
                    draggable
                    role="button"
                    tabIndex={0}
                    aria-current={isActive ? 'true' : undefined}
                    // Явное имя строки: иначе в него попадают подписи дочерних
                    // кнопок («Детали главы», «Удалить главу») и локаторы по роли
                    // находят строку раньше самих кнопок.
                    aria-label={`Глава ${ch.number}${ch.title ? `: ${ch.title}` : ''}`}
                    onKeyDown={e => {
                      // Клавиши дочерних кнопок (детали, удаление, меню) не должны
                      // заодно выбирать главу: строка реагирует только на свой фокус.
                      if (e.target !== e.currentTarget) return;
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      // Пробел иначе прокрутил бы дерево.
                      e.preventDefault();
                      selectChapter(ch.id);
                    }}
                    onDragStart={e => {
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
                    onClick={() => selectChapter(ch.id)}
                    className={cn(
                      // На телефоне строка — тап-таргет не ниже 44px.
                      'group relative flex cursor-pointer items-center gap-1.5 py-2 pl-1.5 pr-1.5 phone:min-h-11',
                      selectableRowClass(isActive),
                      focusRingClass,
                      dragIndex === index && 'opacity-50'
                    )}
                  >
                    <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 dark:text-zinc-600" />

                    <button
                      onClick={e => {
                        e.stopPropagation();
                        toggleExpanded(ch.id);
                      }}
                      aria-label="Детали главы"
                      aria-expanded={isExpanded}
                      className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200"
                    >
                      <ChevronRight
                        className={cn('h-3.5 w-3.5 transition-transform', isExpanded && 'rotate-90')}
                      />
                    </button>

                    <span
                      className={cn(
                        // WS-4: ширина названия ограничена, полное имя — на hover (title).
                        'min-w-0 max-w-[220px] flex-1 truncate text-xs leading-snug',
                        isActive
                          ? 'font-semibold text-zinc-900 dark:text-zinc-100'
                          : 'font-medium text-zinc-600 dark:text-zinc-300'
                      )}
                      title={ch.title || `Глава ${ch.number}`}
                    >
                      <span className="mr-1 text-muted-foreground tabular-nums">{ch.number}.</span>
                      {ch.title || `Глава ${ch.number}`}
                    </span>

                    {/* Метка варианта: номер у него обычный, и без метки главу
                        ветки не отличить от основной линии. */}
                    {branchMark && (
                      <span
                        data-testid="chapter-branch-badge"
                        className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-bold uppercase tracking-normal text-primary"
                      >
                        ветка
                      </span>
                    )}

                    {/* Пульс у пишущейся главы и точка паузы: дерево читает
                        прогон, но не дублирует его карту. */}
                    <RunMark chapterNumber={ch.number} />
                    <StatusBadge status={status} worldPending={worldPending} />

                    {chapters.length > 1 && (
                      <button
                        onClick={e => {
                          e.stopPropagation();
                          void confirmDeleteChapter(ch.id, ch.number, ch.title);
                        }}
                        aria-label="Удалить главу"
                        // Скрытая до hover корзина обязана появляться и при фокусе:
                        // иначе Tab уводил бы фокус на невидимую кнопку.
                        className="shrink-0 rounded p-0.5 text-zinc-300 opacity-0 transition-opacity hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 phone:hidden"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {/* Телефон: постоянные действия строки — hover-иконки на тач
                        недостижимы. Перемещение идёт через `reorderChapters`. */}
                    <ChapterRowActions
                      canMoveUp={index > 0}
                      canMoveDown={index < chapters.length - 1}
                      canDelete={chapters.length > 1}
                      onMoveUp={() => reorderChapters(index, index - 1)}
                      onMoveDown={() => reorderChapters(index, index + 1)}
                      onDelete={() => void confirmDeleteChapter(ch.id, ch.number, ch.title)}
                    />
                  </div>

                  {isExpanded && (
                    <div className="ml-5 mr-1 mt-1 space-y-1.5 rounded-xl bg-zinc-50 px-3 py-2 text-2xs text-muted-foreground dark:bg-zinc-900/60 dark:text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="tabular-nums">{formatVolume(chapterVolume(ch), formats)}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Globe2
                          className={cn(
                            'h-3.5 w-3.5',
                            worldChanges > 0 ? 'text-success' : 'text-muted-foreground'
                          )}
                        />
                        <span>{changesLabel(worldChanges)}</span>
                      </div>
                      {worldRejected > 0 && (
                        <div
                          className="flex items-center gap-1.5 text-warning"
                          title="Записи «Мира» без дословной цитаты: они сохранены, но не применены. Запустите «Мир» ещё раз или подтвердите вручную."
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span className="tabular-nums">{worldRejected} не применено</span>
                        </div>
                      )}
                      {/* План из дерева убран: он живёт в правой панели, где его
                          читают и правят. Здесь — след текста: когда правился и
                          сколько у него версий. */}
                      <div className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span title={ch.contentUpdatedAt ? formatAbsoluteDateTime(ch.contentUpdatedAt) : undefined}>
                          {ch.contentUpdatedAt
                            ? formatRelativeTime(ch.contentUpdatedAt)
                            : 'Дата правки неизвестна'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <History className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="tabular-nums">
                          {versionsLabel(ch.historyCount ?? ch.contentHistory?.length ?? 0)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Объём книги живёт только под текстом редактора (`ChapterMetaRow`). */}
    </aside>
  );
};

/** Дерево глав редко зависит от пропсов — мемоизируем, чтобы не перерисовывать список при тогглах панелей. */
export const ChapterTreeSidebar = React.memo(ChapterTreeSidebarComponent);
