import React, { useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { PLAN } from '../icons/semantics';
import { useBookStore } from '../../stores/useBookStore';
import { buildSceneBoard } from '../../utils/sceneBoard';
import type { Book } from '../../types/book';
import { SCENE_PLAN_FIELDS } from '../../types/scenePlan';
import { cn } from '@/lib/utils';

interface SceneBoardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book;
}

/**
 * Доска сцен: все главы книги и их карточки сцен в одном списке.
 *
 * Это чтение, не второй редактор: правки — в диалоге плана. Клик открывает
 * главу, чтобы сразу поправить карточку на месте.
 */
export const SceneBoardDialog: React.FC<SceneBoardDialogProps> = ({
  open,
  onOpenChange,
  book,
}) => {
  const setActiveChapter = useBookStore(state => state.setActiveChapter);
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  const board = useMemo(() => buildSceneBoard(book), [book]);
  const rows = onlyIncomplete
    ? board.rows.filter(row => row.ready === false || row.scene === null)
    : board.rows;

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<PLAN className="h-5 w-5" />}
      title="Доска сцен"
      description={`${board.ready} готовых из ${board.withScene} карточек · глав: ${board.total}`}
      testId="scene-board-dialog"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={onlyIncomplete ? 'default' : 'outline'}
            size="sm"
            onClick={() => setOnlyIncomplete(value => !value)}
            data-testid="scene-board-incomplete"
            className="h-7 rounded-lg px-2 text-2xs"
          >
            Только неготовые
          </Button>
          <span className="text-2xs text-muted-foreground">
            Без карточки, но с планом: {board.writtenWithoutScene}
          </span>
        </div>

        {rows.length === 0 ? (
          <p className="rounded-2xl bg-zinc-50 p-4 text-center text-xs text-muted-foreground dark:bg-zinc-900/50">
            {onlyIncomplete ? 'Все сцены готовы.' : 'В книге пока нет глав.'}
          </p>
        ) : (
          <ul className="max-h-[60vh] space-y-1.5 overflow-auto pr-1" data-testid="scene-board-list">
            {rows.map(row => (
              <li key={row.chapterId}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveChapter(row.chapterId);
                    onOpenChange(false);
                  }}
                  data-testid={`scene-board-row-${row.chapterNumber}`}
                  className={cn(
                    'w-full rounded-xl border p-2.5 text-left transition-colors',
                    row.ready
                      ? 'border-zinc-200/80 bg-zinc-50/60 hover:border-primary/40 dark:border-zinc-800 dark:bg-zinc-900/40'
                      : 'border-warning/25 bg-warning/5 hover:border-warning/50 dark:border-warning/30 dark:bg-warning/10'
                  )}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                      Глава {row.chapterNumber} · {row.chapterTitle}
                    </span>
                    <span className="text-2xs tabular-nums text-muted-foreground">
                      {row.scene
                        ? `${row.filled} из ${SCENE_PLAN_FIELDS.length} · ${row.ready ? 'готова' : 'не готова'}`
                        : 'карточки нет'}
                    </span>
                  </div>
                  <div className="mt-1 grid gap-0.5 text-2xs leading-snug text-zinc-600 dark:text-zinc-300 sm:grid-cols-2">
                    <span>Цель: {row.scene?.goal || '—'}</span>
                    <span>Поворот: {row.scene?.turn || '—'}</span>
                    <span>Решение: {row.scene?.decision || '—'}</span>
                    <span>Цена: {row.scene?.cost || '—'}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalShell>
  );
};
