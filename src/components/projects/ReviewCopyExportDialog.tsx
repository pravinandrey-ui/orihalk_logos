import React, { useEffect, useState } from 'react';
import type { Book } from '../../types/book';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import {
  createReviewCopyPackage,
  serializeReviewCopy,
} from '../../utils/reviewCopy';
import { downloadFile } from '../../utils/exportHelpers';
import { showSuccess } from '../../utils/toast';
import { DOWNLOAD } from '../icons/semantics';

/** Экспорт рецензионной копии: какие главы и Библию получит рецензент. */
export const ReviewCopyExportDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book | null;
}> = ({ open, onOpenChange, book }) => {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [includeBible, setIncludeBible] = useState(true);

  useEffect(() => {
    if (!open || !book) return;
    setSelected(new Set(book.chapters.map(chapter => chapter.id)));
    setIncludeBible(true);
  }, [open, book]);

  if (!book) return null;

  const toggle = (chapterId: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(chapterId)) next.delete(chapterId);
      else next.add(chapterId);
      return next;
    });
  };

  const exportCopy = () => {
    const pkg = createReviewCopyPackage(book, {
      chapterIds: [...selected],
      includeBible,
    });
    const title = book.title
      .replace(/\s*—\s*рецензия\s*$/i, '')
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .trim();
    const filename = `${title || 'книга'} — рецензия.json`;
    downloadFile(serializeReviewCopy(pkg), filename, 'application/json;charset=utf-8');
    showSuccess('Рецензионная копия сохранена в файл');
    onOpenChange(false);
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Отправить на рецензию"
      description="Рецензент получит выбранные главы в отдельной копии, сможет править текст, комментарии и Библию, а затем вернуть файл."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button onClick={exportCopy} className="gap-1.5" data-testid="review-export-confirm">
            <DOWNLOAD className="h-4 w-4" /> Сохранить копию
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
            Главы в копии
          </div>
          <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-zinc-200/80 p-2 dark:border-zinc-800">
            {book.chapters.map(chapter => (
              <label
                key={chapter.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <Checkbox
                  checked={selected.has(chapter.id)}
                  onCheckedChange={() => toggle(chapter.id)}
                />
                <span className="min-w-0 truncate">
                  Глава {chapter.number}. {chapter.title}
                </span>
              </label>
            ))}
          </div>
        </div>
        <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-zinc-50 p-3 text-xs dark:bg-zinc-800/40">
          <Checkbox checked={includeBible} onCheckedChange={value => setIncludeBible(value === true)} />
          <span>
            <span className="font-medium text-foreground">Передать Библию мира</span>
            <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
              Рецензент сможет предложить правки персонажей, локаций и хронологии. Без галочки
              он получит только текст выбранных глав.
            </span>
          </span>
        </label>
      </div>
    </ModalShell>
  );
};
