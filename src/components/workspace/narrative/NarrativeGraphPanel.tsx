import React, { useEffect, useMemo, useState } from 'react';
import { ARROW_RIGHT, BRANCH, CONTINUITY, REMOVE } from '../../icons/semantics';
import { useBookStore } from '../../../stores/useBookStore';
import type { Book } from '../../../types/book';
import { buildNarrativeGraph } from '../../../utils/narrativeGraph';
import { askConfirm } from '../../../utils/confirmAction';
import { cn } from '@/lib/utils';
import { Button } from '../../ui/button';
import { NarrativeGraphCanvas } from './NarrativeGraphCanvas';

export interface NarrativeGraphPanelProps {
  /** Книга, граф которой показываем. `null` — книга не открыта. */
  book: Book | null;
  /**
   * Вызывается после действий «Перейти к главе» и «Вариант от этой главы»:
   * диалог закрывается, а встроенная панель просто остаётся на месте.
   */
  onClose?: () => void;
  /** Встроенная панель: переход к выбранной главе в рабочей зоне. */
  onGoToChapter?: () => void;
  className?: string;
}

/**
 * Содержимое «Графа сюжета» без оболочки диалога.
 *
 * Используется и в разделе «Сюжет» Библии мира, и в старом диалоге из меню
 * рабочей зоны — чтобы не держать две копии канвы и действий.
 */
export const NarrativeGraphPanel: React.FC<NarrativeGraphPanelProps> = ({
  book,
  onClose,
  onGoToChapter,
  className,
}) => {
  const activeChapterId = useBookStore(state => state.activeChapterId);
  const setActiveChapter = useBookStore(state => state.setActiveChapter);
  const addChapterVariant = useBookStore(state => state.addChapterVariant);
  const removeBranch = useBookStore(state => state.removeBranch);

  const [selectedId, setSelectedId] = useState<string | null>(activeChapterId);

  // Стартуем с главы, которая открыта в редакторе: автор приходит сюда
  // «из главы», а не с чистого листа.
  useEffect(() => {
    setSelectedId(activeChapterId);
  }, [activeChapterId]);

  const graph = useMemo(() => (book ? buildNarrativeGraph(book) : null), [book]);
  const selected = selectedId && graph ? graph.byId.get(selectedId) : undefined;
  const branch = selected?.branchId
    ? graph?.branches.find(item => item.id === selected.branchId)
    : undefined;
  const variantCount = selected?.branchId
    ? (graph?.nodes.filter(node => node.branchId === selected.branchId).length ?? 0)
    : 0;

  const goToChapter = () => {
    if (!selected) return;
    setActiveChapter(selected.chapter.id);
    if (onGoToChapter) onGoToChapter();
    else onClose?.();
  };

  const createVariant = () => {
    if (!selected) return;
    const createdId = addChapterVariant(selected.chapter.id);
    if (!createdId) return;
    setActiveChapter(createdId);
    onClose?.();
  };

  const deleteBranch = async () => {
    if (!branch) return;
    const confirmed = await askConfirm({
      title: `Удалить ветку «${branch.title}»?`,
      description: 'Главы ветки будут удалены. Основная линия и её номера останутся как есть.',
      confirmLabel: 'Удалить ветку',
      danger: true,
    });
    if (!confirmed) return;
    removeBranch(branch.id);
    setSelectedId(activeChapterId);
  };

  if (!book || !graph) {
    return <p className={cn('text-xs text-muted-foreground', className)}>Книга не открыта.</p>;
  }

  return (
    <div className={cn('space-y-3', className)}>
      <NarrativeGraphCanvas
        book={book}
        selectedId={selectedId}
        activeChapterId={activeChapterId}
        onSelect={setSelectedId}
      />

      {selected ? (
        <div
          data-testid="narrative-selection"
          className="space-y-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/50"
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              Глава {selected.chapter.number}.{' '}
              {selected.chapter.title?.trim() || `Глава ${selected.chapter.number}`}
            </p>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              {branch
                ? `Ветка «${branch.title}» · ${variantCount} гл. в ветке`
                : selected.predecessors.length > 1
                  ? 'Слияние: сходятся несколько линий'
                  : 'Основная линия'}
              {selected.chapter.pov ? ` · фокал: ${selected.chapter.pov}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={goToChapter}
              data-testid="narrative-go-to-chapter"
              className="h-8 gap-1.5 rounded-xl text-xs"
            >
              <ARROW_RIGHT className="h-3.5 w-3.5" />
              Перейти к главе
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={createVariant}
              data-testid="narrative-add-variant"
              className="h-8 gap-1.5 rounded-xl text-xs"
            >
              <BRANCH className="h-3.5 w-3.5 text-primary" />
              Вариант от этой главы
            </Button>
            {branch && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void deleteBranch()}
                data-testid="narrative-remove-branch"
                className="h-8 gap-1.5 rounded-xl text-xs text-danger hover:text-danger"
              >
                <REMOVE className="h-3.5 w-3.5" />
                Удалить ветку
              </Button>
            )}
          </div>

          {branch && (
            <p className="flex items-start gap-1.5 text-2xs leading-relaxed text-muted-foreground">
              <CONTINUITY className="mt-0.5 h-3 w-3 shrink-0" />
              Вариант продолжает историю от развилки: остальные главы ветки в основной
              сюжет и в финал книги не входят.
            </p>
          )}
        </div>
      ) : (
        <p className="text-2xs text-muted-foreground">
          Выберите главу на графе, чтобы перейти к ней или ответвить вариант.
        </p>
      )}
    </div>
  );
};
