import React from 'react';
import { ArrowDown, ArrowUp, MoreHorizontal, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export interface ChapterRowActionsProps {
  canMoveUp: boolean;
  canMoveDown: boolean;
  canDelete: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

/**
 * Действия строки главы в дереве.
 *
 * Раньше это были hover-иконки: на тач-экране их просто не достать. Здесь —
 * постоянная кнопка «⋯» с теми же действиями. Перемещение идёт существующим
 * путём стора (`reorderChapters`), удаление — тем же подтверждением, что и у
 * корзины на десктопе: второго правила записи в книгу не появляется.
 *
 * Кнопка живёт только на телефоне (`phone:`): десктопная строка остаётся с
 * hover-корзиной, поэтому раскладка больших экранов не меняется.
 */
export const ChapterRowActions: React.FC<ChapterRowActionsProps> = ({
  canMoveUp,
  canMoveDown,
  canDelete,
  onMoveUp,
  onMoveDown,
  onDelete,
}) => (
  <span
    // Строка дерева выбирает главу по клику: меню не должно заодно её открывать.
    onClick={event => event.stopPropagation()}
    className="shrink-0"
  >
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Действия главы"
          data-testid="chapter-row-menu"
          className="hidden h-7 w-7 shrink-0 phone:inline-flex"
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 rounded-xl p-1">
        <DropdownMenuItem
          disabled={!canMoveUp}
          onSelect={onMoveUp}
          data-testid="chapter-row-up"
          className="cursor-pointer gap-2 rounded-lg text-xs"
        >
          <ArrowUp className="h-3.5 w-3.5" />
          Выше
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!canMoveDown}
          onSelect={onMoveDown}
          data-testid="chapter-row-down"
          className="cursor-pointer gap-2 rounded-lg text-xs"
        >
          <ArrowDown className="h-3.5 w-3.5" />
          Ниже
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={!canDelete}
          onSelect={onDelete}
          data-testid="chapter-row-delete"
          className="cursor-pointer gap-2 rounded-lg text-xs text-danger focus:text-danger"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Удалить
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </span>
);
