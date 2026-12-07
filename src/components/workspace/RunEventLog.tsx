import React from 'react';
import { AlertTriangle, Ban, CheckCircle2, Clock, Flag, Info, MessagesSquare, PauseCircle, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatRunDuration, type RunEvent, type RunEventKind } from '../../utils/runEvents';
import { formatClockTime } from '../../utils/time';

/**
 * Журнал событий прогона: старт, этап, пауза, предупреждение, ошибка, стоп.
 *
 * Монитор отвечал на «где мы», но не на «что случилось»: предупреждения
 * показывались тостами и исчезали, длительности этапов не были видны нигде.
 * Теперь журнал — отдельная вкладка дока (а не подвал карты), с фильтрами и
 * действием «Открыть в чате» у событий служебных агентов.
 *
 * Компонент — чистый список: данные приходят из `useRunStore.events`
 * (сессионный буфер, кап 200).
 */

const KIND_ICON: Record<RunEventKind, React.ReactNode> = {
  start: <Play className="h-3 w-3" aria-hidden />,
  chapter: <CheckCircle2 className="h-3 w-3" aria-hidden />,
  stage: <Clock className="h-3 w-3" aria-hidden />,
  pause: <PauseCircle className="h-3 w-3" aria-hidden />,
  resume: <Play className="h-3 w-3" aria-hidden />,
  warning: <AlertTriangle className="h-3 w-3" aria-hidden />,
  error: <Ban className="h-3 w-3" aria-hidden />,
  stop: <Ban className="h-3 w-3" aria-hidden />,
  finish: <Flag className="h-3 w-3" aria-hidden />,
};

const LEVEL_CLASS: Record<RunEvent['level'], string> = {
  info: 'text-muted-foreground',
  warning: 'text-warning',
  error: 'text-danger',
  pause: 'text-warning',
};

export const RunEventLog: React.FC<{
  events: RunEvent[];
  /** `true` — список занимает всю высоту вкладки, без фиксированного `max-h-40`. */
  fill?: boolean;
  /** «Открыть в чате»: показывается у событий служебных агентов (`agentId`). */
  onOpenChat?: (event: RunEvent) => void;
  className?: string;
}> = ({ events, fill = false, onOpenChat, className }) => {
  if (events.length === 0) {
    return (
      <p data-testid="run-event-log-empty" className="text-2xs text-muted-foreground">
        Событий пока нет: журнал заполняется по ходу прогона.
      </p>
    );
  }

  // Свежее сверху: автор смотрит на последнее, а не листает вниз.
  const ordered = [...events].reverse();

  return (
    <ol
      data-testid="run-event-log"
      className={cn(
        'space-y-1 overflow-y-auto pr-1 scrollbar-soft',
        fill ? 'min-h-0 flex-1' : 'max-h-40',
        className
      )}
    >
      {ordered.map(event => (
        <li
          key={event.id}
          data-kind={event.kind}
          className={cn('flex items-start gap-1.5 text-2xs leading-snug', LEVEL_CLASS[event.level])}
        >
          <span className="mt-0.5 shrink-0">{KIND_ICON[event.kind] ?? <Info className="h-3 w-3" aria-hidden />}</span>
          <span className="min-w-0 flex-1 break-words">{event.text}</span>
          {onOpenChat && event.agentId && (
            <button
              type="button"
              onClick={() => onOpenChat(event)}
              data-testid="run-event-open-chat"
              className="flex shrink-0 items-center gap-1 rounded-lg border border-primary/25 px-1.5 py-0.5 text-2xs font-semibold text-primary transition-colors hover:bg-primary/10"
            >
              <MessagesSquare className="h-3 w-3" aria-hidden />
              Открыть в чате
            </button>
          )}
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {event.durationMs !== undefined ? formatRunDuration(event.durationMs) : null}
          </span>
          <span className="shrink-0 tabular-nums text-muted-foreground/70">
            {formatClockTime(event.at)}
          </span>
        </li>
      ))}
    </ol>
  );
};
