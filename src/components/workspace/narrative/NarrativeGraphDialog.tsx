import React, { useEffect, useMemo, useState } from 'react';
import { GitBranch, GitMerge, MoveRight, Trash2 } from 'lucide-react';
import { useBookStore } from '../../../stores/useBookStore';
import { buildNarrativeGraph } from '../../../utils/narrativeGraph';
import { askConfirm } from '../../../utils/confirmAction';
import { Button } from '../../ui/button';
import { ModalShell } from '../../ui/modal-shell';
import { NarrativeGraphCanvas } from './NarrativeGraphCanvas';

interface NarrativeGraphDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * «Граф сюжета» — единственный вход в нелинейность.
 *
 * Почему диалог, а не режим дерева: развилка — редкое структурное действие, и
 * оно не должно менять ежедневный вид рабочей зоны. Дерево получает только
 * следствие (пилюлю ветки), а решения принимаются здесь, где видна форма книги
 * целиком.
 *
 * Действия намеренно оставлены тремя: перейти к главе, ответвить вариант,
 * удалить ветку. Всё остальное (порядок, предков) уже умеет граф.
 */
export const NarrativeGraphDialog: React.FC<NarrativeGraphDialogProps> = ({ open, onOpenChange }) => {
  const book = useBookStore(state => state.currentBook);
  const activeChapterId = useBookStore(state => state.activeChapterId);
  const setActiveChapter = useBookStore(state => state.setActiveChapter);
  const addChapterVariant = useBookStore(state => state.addChapterVariant);
  const removeBranch = useBookStore(state => state.removeBranch);

  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Каждое открытие начинается с главы, которая открыта в редакторе: автор
  // приходит сюда «из главы», а не с чистого листа.
  useEffect(() => {
    if (!open) return;
    setSelectedId(activeChapterId);
  }, [open, activeChapterId]);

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
    onOpenChange(false);
  };

  const createVariant = () => {
    if (!selected) return;
    const createdId = addChapterVariant(selected.chapter.id);
    if (!createdId) return;
    setActiveChapter(createdId);
    onOpenChange(false);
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

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="4xl"
      title="Граф сюжета"
      description="Форма книги: что идёт по основной линии, где развилка и где линии сходятся."
      icon={<GitBranch className="h-5 w-5" />}
      testId="narrative-graph"
      footer={
        <Button
          variant="outline"
          size="sm"
          onClick={() => onOpenChange(false)}
          className="rounded-xl text-xs"
        >
          Закрыть
        </Button>
      }
    >
      {book && graph ? (
        <div className="space-y-3">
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
                  <MoveRight className="h-3.5 w-3.5" />
                  Перейти к главе
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={createVariant}
                  data-testid="narrative-add-variant"
                  className="h-8 gap-1.5 rounded-xl text-xs"
                >
                  <GitBranch className="h-3.5 w-3.5 text-primary" />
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
                    <Trash2 className="h-3.5 w-3.5" />
                    Удалить ветку
                  </Button>
                )}
              </div>

              {branch && (
                <p className="flex items-start gap-1.5 text-2xs leading-relaxed text-muted-foreground">
                  <GitMerge className="mt-0.5 h-3 w-3 shrink-0" />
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
      ) : (
        <p className="text-xs text-muted-foreground">Книга не открыта.</p>
      )}
    </ModalShell>
  );
};
