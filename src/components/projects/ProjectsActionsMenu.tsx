/**
 * Меню «Дополнительные действия» на экране «Проекты».
 *
 * Вынесено из `ProjectManager`, чтобы файл не рос: у него бюджет 515 строк, а
 * меню — самостоятельный шов (два входа в перенос данных, оба через шину команд).
 *
 * Почему через `emitAppCommand`, а не пропсами: мастер импорта книги живёт на
 * корне приложения, и второй его экземпляр внутри «Проектов» был бы отдельным
 * состоянием с тем же именем.
 */
import React from 'react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { ArrowDownUp, BookOpen, MoreHorizontal, Users } from 'lucide-react';
import { emitAppCommand } from '../../utils/commandBus';

interface ProjectsActionsMenuProps {
  /** Открыть мастер «Импорт и экспорт» на вкладке «Экспорт». */
  onOpenTransfer?: () => void;
  /** Загрузить файл рецензионной копии. */
  onOpenReviewCopy?: () => void;
}

export const ProjectsActionsMenu: React.FC<ProjectsActionsMenuProps> = ({
  onOpenTransfer,
  onOpenReviewCopy,
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button variant="outline" size="icon" aria-label="Дополнительные действия">
        <MoreHorizontal className="w-4 h-4" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="rounded-xl p-2">
      {/* Один шаблон строки меню на все входы: слот иконки 16px, `gap-2.5`,
          подпись в `flex-1`. Тогда «Импорт книги из файла…» стоит вровень с
          подписью и совпадает с меню профиля в шапке. */}
      <DropdownMenuItem
        onClick={() => onOpenTransfer?.()}
        disabled={!onOpenTransfer}
        className="gap-2.5 rounded-xl py-2 cursor-pointer"
      >
        <ArrowDownUp className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">Загрузить или сохранить…</span>
      </DropdownMenuItem>
      {/* Импорт чужой рукописи: вход нужен именно здесь, когда книг ещё нет —
          пользователь приходит с готовым файлом, а не с идеей. */}
      <DropdownMenuItem
        onClick={() => emitAppCommand({ type: 'open-book-import' })}
        data-testid="projects-book-import"
        className="gap-2.5 rounded-xl py-2 cursor-pointer"
      >
        <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">Загрузить рукопись…</span>
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={() => onOpenReviewCopy?.()}
        disabled={!onOpenReviewCopy}
        data-testid="projects-review-copy-import"
        className="gap-2.5 rounded-xl py-2 cursor-pointer"
      >
        <Users className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="flex-1">Загрузить рецензионную копию…</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);
