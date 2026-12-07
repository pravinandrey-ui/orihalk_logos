import React, { useMemo, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Book } from '../../../types/book';
import { buildNarrativeGraph } from '../../../utils/narrativeGraph';
import { Button } from '../../ui/button';
import { clipNodeTitle, edgePath, layoutNarrative, type NarrativeNodeBox } from './layout';

interface NarrativeGraphCanvasProps {
  book: Book;
  /** Глава, выбранная в графе: под канвой показываются действия. */
  selectedId: string | null;
  /** Глава, открытая в редакторе: помечается точкой. */
  activeChapterId: string | null;
  onSelect: (chapterId: string) => void;
}

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 1.6;
const ZOOM_STEP = 0.15;

/**
 * Канва графа сюжета: SVG без внешних зависимостей.
 *
 * Зум — кнопками (масштаб меняет и `viewBox`, и размер), пан — обычный скролл
 * контейнера: на телефоне это привычный жест, а собственный drag-пан отнимал бы
 * тап у узлов. Колесо не перехватываем — страница должна прокручиваться.
 */
export const NarrativeGraphCanvas: React.FC<NarrativeGraphCanvasProps> = ({
  book,
  selectedId,
  activeChapterId,
  onSelect,
}) => {
  const [zoom, setZoom] = useState(1);

  const graph = useMemo(() => buildNarrativeGraph(book), [book]);
  const layout = useMemo(() => layoutNarrative(graph.order, graph.edges), [graph]);

  const renderNode = (box: NarrativeNodeBox) => {
    const chapter = box.node.chapter;
    const isVariant = Boolean(box.node.branchId);
    const isMerge = box.node.predecessors.length > 1;
    const isSelected = chapter.id === selectedId;
    const isActive = chapter.id === activeChapterId;
    const title = chapter.title?.trim() || `Глава ${chapter.number}`;

    return (
      <g
        key={box.id}
        data-testid="narrative-node"
        data-chapter-id={chapter.id}
        data-branch-id={box.node.branchId ?? ''}
        role="button"
        tabIndex={0}
        aria-label={`Глава ${chapter.number}: ${title}${isVariant ? ' (ветка)' : ''}`}
        aria-pressed={isSelected}
        onClick={() => onSelect(chapter.id)}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onSelect(chapter.id);
          }
        }}
        className="cursor-pointer focus:outline-none"
      >
        <rect
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          rx={14}
          strokeWidth={isSelected ? 2.5 : 1.5}
          className={cn(
            'transition-colors',
            isVariant
              ? 'fill-primary/5 stroke-primary/70'
              : 'fill-white stroke-zinc-200 dark:fill-zinc-900 dark:stroke-zinc-700',
            isSelected && 'stroke-primary fill-primary/10'
          )}
        />
        {/* Слияние — двойная обводка: видно, что сюда сходятся две линии. */}
        {isMerge && (
          <rect
            x={box.x + 3}
            y={box.y + 3}
            width={box.width - 6}
            height={box.height - 6}
            rx={11}
            strokeWidth={1}
            className="fill-none stroke-zinc-300 dark:stroke-zinc-600"
          />
        )}

        <text
          x={box.x + 14}
          y={box.y + 22}
          className={cn(
            'text-xs font-bold tabular-nums',
            isVariant ? 'fill-primary' : 'fill-zinc-400 dark:fill-zinc-500'
          )}
        >
          {chapter.number}.
        </text>
        <text
          x={box.x + 14}
          y={box.y + 40}
          className="text-xs font-semibold fill-zinc-800 dark:fill-zinc-100"
        >
          {clipNodeTitle(title)}
        </text>

        {chapter.pov && (
          <g data-testid="narrative-node-pov">
            <rect
              x={box.x + box.width - 40}
              y={box.y - 8}
              width={34}
              height={16}
              rx={8}
              className="fill-primary"
            />
            <text
              x={box.x + box.width - 23}
              y={box.y + 3}
              textAnchor="middle"
              className="text-2xs font-bold fill-white"
            >
              POV
            </text>
          </g>
        )}

        {isActive && (
          <circle cx={box.x + box.width - 12} cy={box.y + 12} r={3.5} className="fill-primary" />
        )}
      </g>
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Уменьшить"
          data-testid="narrative-zoom-out"
          onClick={() => setZoom(value => Math.max(ZOOM_MIN, Number((value - ZOOM_STEP).toFixed(2))))}
          className="h-7 w-7 rounded-lg text-muted-foreground"
        >
          <Minus className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Увеличить"
          data-testid="narrative-zoom-in"
          onClick={() => setZoom(value => Math.min(ZOOM_MAX, Number((value + ZOOM_STEP).toFixed(2))))}
          className="h-7 w-7 rounded-lg text-muted-foreground"
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Масштаб 100%"
          data-testid="narrative-zoom-reset"
          onClick={() => setZoom(1)}
          className="h-7 w-7 rounded-lg text-muted-foreground"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div
        data-testid="narrative-canvas"
        className="max-h-[46vh] overflow-auto rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-2 dark:border-zinc-800 dark:bg-zinc-900/40"
      >
        {layout.nodes.length === 0 ? (
          <p className="p-4 text-xs text-muted-foreground">В книге пока нет глав.</p>
        ) : (
          <svg
            role="group"
            aria-label="Граф сюжета"
            width={Math.round(layout.width * zoom)}
            height={Math.round(layout.height * zoom)}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
          >
            {layout.edges.map((edge, index) => (
              <path
                key={`${edge.from.id}-${edge.to.id}-${index}`}
                d={edgePath(edge)}
                fill="none"
                strokeWidth={edge.kind === 'mainline' ? 1.5 : 2}
                strokeLinejoin="round"
                className={cn(
                  edge.kind === 'mainline'
                    ? 'stroke-zinc-300 dark:stroke-zinc-600'
                    : edge.kind === 'branch'
                      ? 'stroke-primary/70'
                      : 'stroke-primary'
                )}
              />
            ))}
            {layout.nodes.map(renderNode)}
          </svg>
        )}
      </div>

      {/* Легенда в одну строку: цвет ребра объясняется там, где он появляется. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-zinc-300 dark:bg-zinc-600" />
          основная линия
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-primary/70" />
          ветка
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-primary" />
          слияние
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-full bg-primary px-1 text-2xs font-bold text-primary-foreground">POV</span>
          точка зрения
        </span>
      </div>
    </div>
  );
};
