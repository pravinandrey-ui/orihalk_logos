import React from 'react';
import { Book } from '../../types/book';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { chapterVolume, formatVolume, type CounterFormat } from '../../utils/volumeCounters';
import { cn } from '@/lib/utils';
import {
  PANEL_RAIL,
  RAIL_BTN,
  PANEL_HEADER_BTN,
  WORKSPACE_BOTTOM_ROW,
  WORKSPACE_TOP_ROW,
  WORKSPACE_TOP_ROW_BORDER,
} from './workspaceChrome';
import { RailButton } from './chapterTreeStatus';
import { STATUS_META, getChapterStatus } from './chapterTreeStatusUtils';
import { PanelLeftOpen, Plus } from 'lucide-react';

/**
 * Свёрнутое дерево глав: только иконки.
 *
 * Отдельный файл, а не ветка внутри `ChapterTreeSidebar`: у рейла своя разметка
 * (первая строка держит высоту шапок колонок, линия `border-b` остаётся сквозной),
 * и вместе с полным деревом файл перестаёт влезать в бюджет 400 строк.
 */
export const ChapterTreeRail: React.FC<{
  book: Book;
  activeChapterId: string | null;
  /** Набор счётчиков объёма (настройка одна на приложение). */
  formats: CounterFormat[];
  onSelectChapter: (chapterId: string) => void;
  onAddChapter: () => void;
  onExpand?: () => void;
}> = ({ book, activeChapterId, formats, onSelectChapter, onAddChapter, onExpand }) => (
  <aside
    className={cn(
      'flex h-full flex-col items-center border-r border-zinc-200/80 bg-white dark:border-zinc-800/80 dark:bg-zinc-950',
      // Закрытый вид — объявленный токен, а не свёрнутая колонка «на глаз».
      PANEL_RAIL
    )}
  >
    {/* Первая строка рейла держит высоту шапок колонок: линия `border-b`
        остаётся сквозной и в свёрнутом виде. */}
    <div
      data-testid="chapter-tree-header"
      className={cn(
        'flex w-full shrink-0 items-center justify-center',
        WORKSPACE_TOP_ROW,
        WORKSPACE_TOP_ROW_BORDER
      )}
    >
      {onExpand && (
        <RailButton label="Развернуть" onClick={onExpand} className={PANEL_HEADER_BTN}>
          <PanelLeftOpen className="h-4 w-4" />
        </RailButton>
      )}
    </div>

    <div className="flex w-full flex-col items-center gap-1 py-2">
      <RailButton label="Добавить главу" onClick={onAddChapter}>
        <Plus className="h-5 w-5" />
      </RailButton>
    </div>

    {/* `py-2`: статус-дот висит над кнопкой (`-top-0.5`), и без верхнего отступа
        `overflow-y-auto` срезал его у первой главы. Отступ симметричен снизу —
        у последней главы дот не прилипает к краю. */}
    <div className="mt-1 flex w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto px-1.5 py-2 scrollbar-soft">
      {book.chapters.map(ch => {
        const isActive = ch.id === activeChapterId;
        // Рейлу нужен только цвет точки: отдельная отметка «мир не учтён» здесь
        // не дублируется — она живёт в развёрнутом дереве.
        const { status } = getChapterStatus(ch, book);
        return (
          <Tooltip key={ch.id}>
            <TooltipTrigger asChild>
              <button
                onClick={() => onSelectChapter(ch.id)}
                className={cn(
                  'relative flex shrink-0 items-center justify-center rounded-xl text-2xs font-semibold transition-colors',
                  // Ярус рейла: номерная кнопка 36px внутри 56px (`RAIL_BTN`).
                  RAIL_BTN,
                  isActive
                    ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-muted-foreground hover:bg-zinc-100 dark:text-muted-foreground dark:hover:bg-zinc-800'
                )}
              >
                {ch.number}
                <span
                  className={cn(
                    'absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-zinc-950',
                    STATUS_META[status].dot
                  )}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-[220px] text-xs">
              <span className="font-semibold">{ch.title || `Глава ${ch.number}`}</span>
              <span className="mt-0.5 block text-2xs opacity-80">
                {STATUS_META[status].label} · {formatVolume(chapterVolume(ch), formats)}
              </span>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>

    {/* Нижняя линия рейла: одна высота с футерами дерева, редактора и правой
        панели. Число глав — единственный смысл, который здесь не дублирует
        номер активной главы. */}
    <div
      data-testid="chapter-tree-rail-footer"
      className={cn(
        'flex w-full shrink-0 items-center justify-center border-t border-zinc-200/80 dark:border-zinc-800/80',
        WORKSPACE_BOTTOM_ROW
      )}
    >
      <span className="text-2xs tabular-nums text-muted-foreground" title="Глав в книге">
        {book.chapters.length}
      </span>
    </div>
  </aside>
);
