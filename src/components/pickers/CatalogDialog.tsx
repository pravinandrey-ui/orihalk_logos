/**
 * Диалог каталога: тот же каркас, что у жанрового выбора — шапка с заголовком и
 * легендой, прокручиваемое тело, подвал с одним CTA.
 *
 * Почему отдельный файл: панель описания, поиск и список — не диалог. Диалог —
 * это рамка (`max-h-[85vh] max-w-3xl rounded-2xl p-0`), слой показа и подвал.
 * Вложенных диалогов здесь нет: «Свой жанр» — инлайн-поле в подвале, а панель
 * описания — не окно (слои: header 40 → диалоги 50 → API 60 не нарушаем).
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';

export interface CatalogDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Иконка перед заголовком (глиф без подложки). */
  icon?: ReactNode;
  /** Подвал: «Создать своё», счётчик и один CTA. */
  footer?: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}

export function CatalogDialog({
  open,
  onOpenChange,
  title,
  description,
  icon,
  footer,
  children,
  testId,
  className,
}: CatalogDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid={testId}
        className={cn(
          'flex max-h-[85vh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:w-full',
          className
        )}
      >
        <DialogHeader className="border-b border-zinc-200/80 px-5 py-4 dark:border-zinc-800">
          <DialogTitle className="flex items-center gap-2 text-base">
            {icon}
            <span className="min-w-0">{title}</span>
          </DialogTitle>
          {description && (
            <DialogDescription className="text-xs">{description}</DialogDescription>
          )}
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col px-4 py-3">{children}</div>

        {footer && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 px-4 py-3 dark:border-zinc-800">
            {footer}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
