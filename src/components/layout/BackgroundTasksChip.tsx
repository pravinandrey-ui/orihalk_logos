import React from 'react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { BUSY } from '../icons/uiGlyphs';
import { cn } from '@/lib/utils';
import {
  useBackgroundTasksStore,
  runningTasks,
} from '../../stores/useBackgroundTasksStore';
import { openBackgroundTask, progressLabel } from '../../utils/backgroundTasks';

/**
 * Индикатор фоновых операций в шапке: «идёт что-то, окно можно закрыть».
 *
 * Пока задача одна — это компактная кнопка «спиннер + число», клик ведёт туда,
 * где виден результат. Когда задач несколько, кнопка раскрывает меню: название,
 * прогресс и «Открыть». Задач нет — чипса нет: шапка не показывает пустой слот.
 *
 * Состояние — из `useBackgroundTasksStore` (сессия, не книга): индикатор не
 * зависити от того, открыта ли модалка операции.
 */
export const BackgroundTasksChip: React.FC<{ className?: string }> = ({ className }) => {
  const tasks = useBackgroundTasksStore(state => state.tasks);
  const running = runningTasks(tasks);
  if (running.length === 0) return null;

  const single = running.length === 1 ? running[0] : null;

  if (single) {
    return (
      <Button
        variant="ghost"
        size="sm"
        data-testid="background-tasks-chip"
        aria-label={`${single.title}: ${progressLabel(single.progress)}`}
        title={`${single.title} · ${progressLabel(single.progress)} — открыть`}
        onClick={() => openBackgroundTask(single)}
        className={cn(
          'h-8 gap-1.5 rounded-xl px-2 text-2xs font-semibold text-primary',
          className
        )}
      >
        <BUSY className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        <span className="tabular-nums">1</span>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-testid="background-tasks-chip"
          aria-label={`Фоновые задачи: ${running.length}`}
          className={cn(
            'h-8 gap-1.5 rounded-xl px-2 text-2xs font-semibold text-primary',
            className
          )}
        >
          <BUSY className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span className="tabular-nums">{running.length}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 rounded-2xl p-2">
        <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Идёт в фоне
        </DropdownMenuLabel>
        {running.map(task => (
          <DropdownMenuItem
            key={task.id}
            onClick={() => openBackgroundTask(task)}
            data-testid="background-task-row"
            className="flex cursor-pointer flex-col items-start gap-0.5 rounded-xl px-2 py-1.5"
          >
            <span className="w-full truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              {task.title}
            </span>
            <span className="w-full truncate text-2xs text-muted-foreground">
              {progressLabel(task.progress)} · Открыть
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
