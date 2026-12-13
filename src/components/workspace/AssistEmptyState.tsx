import React from 'react';
import { Button } from '../ui/button';
import { emitAppCommand } from '../../utils/commandBus';

interface AssistEmptyStateProps {
  /** Первый незакрытый этап-помощник: его и запускает кнопка. */
  agentId: string;
}

/**
 * Пустая глава в контуре «Я пишу сам».
 *
 * В обычном контуре подсказка зовёт агента «Написать текст», а здесь писать
 * нечего и некому — текст пишет автор. Поэтому вместо «нажмите Текст» честная
 * фраза и один вход: запуск первого незакрытого помощника. Команда та же
 * (`run-agent`), что у чипсов, — второго пути запуска не появляется.
 */
export const AssistEmptyState: React.FC<AssistEmptyStateProps> = ({ agentId }) => (
  <div
    data-testid="assist-empty-state"
    className="pointer-events-none absolute inset-x-4 top-24 z-10 flex flex-col items-center gap-2 text-center"
  >
    <p className="max-w-sm rounded-2xl border border-zinc-200/80 bg-white/90 px-4 py-3 text-xs leading-relaxed text-muted-foreground shadow-sm backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-900/90">
      Напишите главу — помощники проверят её, когда текст появится.
    </p>
    <Button
      size="sm"
      variant="outline"
      data-testid="assist-empty-run"
      className="pointer-events-auto h-8 gap-1.5 rounded-xl text-xs"
      onClick={() => emitAppCommand({ type: 'run-agent', agentId })}
    >
      Проверить главу
    </Button>
  </div>
);
