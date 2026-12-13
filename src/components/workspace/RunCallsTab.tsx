import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useRunStore, type RunCallRow } from '../../stores/useRunStore';
import { API_PHASE_LABELS, useApiStatsStore } from '../../stores/useApiStatsStore';

/** Статус строки — цветным текстом, а не плашкой: список не должен пестреть. */
const STATUS_META: Record<RunCallRow['status'], { label: string; className: string }> = {
  success: { label: 'успех', className: 'text-success' },
  error: { label: 'ошибка', className: 'text-danger' },
  aborted: { label: 'отменён', className: 'text-warning' },
};

/** «02:14» — длительность вызова в минутах и секундах. */
function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

/** «1 240» — токены и всё остальное читаются без разделителя тысяч-монстра. */
function formatTokens(tokens: number): string {
  return tokens.toLocaleString('ru-RU');
}

/**
 * Вкладка «Вызовы» монитора прогона.
 *
 * Отвечает на вопрос «что именно сейчас тратит ключ»: сверху — активный вызов
 * (фаза и секундомер), ниже — плоский список всех запросов с начала прогона,
 * включая служебных агентов (паспорт главы, компактор, финализатор, адаптер).
 *
 * Источник — **проекция** журнала API (`useRunStore.calls`): вкладка ничего не
 * пишет и не считает заново, только показывает уже закрытые вызовы.
 */
export const RunCallsTab: React.FC = () => {
  const calls = useRunStore(state => state.calls);
  const active = useApiStatsStore(state => state.activeRequest);

  // Секундомер активного вызова: интервал пересоздаётся только на его старте.
  const startedAt = active?.startedAt;
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    if (startedAt === undefined) {
      setElapsedMs(0);
      return;
    }
    setElapsedMs(Date.now() - startedAt);
    const interval = setInterval(() => setElapsedMs(Date.now() - startedAt), 500);
    return () => clearInterval(interval);
  }, [startedAt]);

  const phase = active?.phase ?? 'prepare';

  return (
    <div className="space-y-2">
      {/* Текущий вызов: фаза и секундомер. Без него список выглядит «застывшим». */}
      {active ? (
        <div
          data-testid="run-calls-active"
          className="flex items-center gap-2 rounded-xl border border-zinc-200 border-l-4 border-l-primary bg-zinc-50 px-2.5 py-2 text-2xs dark:border-zinc-800 dark:border-l-primary dark:bg-zinc-800/40"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold text-zinc-800 dark:text-zinc-100">{active.agentName}</span>
            <span className="ml-1.5 text-muted-foreground">
              {API_PHASE_LABELS[phase] ?? phase} · {active.provider} · {active.model}
            </span>
          </span>
          <span className="shrink-0 font-mono tabular-nums text-primary">
            {formatDuration(elapsedMs)}
          </span>
        </div>
      ) : (
        <p className="text-2xs text-muted-foreground">
          Активного запроса нет — прогон ждёт решения, а не модель.
        </p>
      )}

      {calls.length === 0 ? (
        <p className="rounded-xl bg-zinc-50 px-3 py-4 text-center text-2xs text-muted-foreground dark:bg-zinc-800/40">
          Вызовов в этом прогоне ещё не было.
        </p>
      ) : (
        <ul
          data-testid="run-calls-list"
          className="divide-y divide-zinc-200/70 overflow-hidden rounded-xl border border-zinc-200/80 dark:divide-zinc-800/70 dark:border-zinc-800"
        >
          {calls.map(row => {
            const meta = STATUS_META[row.status];
            return (
              <li
                key={`${row.id}-${row.at}`}
                data-testid="run-call-row"
                className="flex h-8 items-center gap-2 px-2 text-2xs"
              >
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                    {row.agentName}
                  </span>
                  {row.service && (
                    <span className="ml-1.5 rounded border border-zinc-200 px-1 text-2xs text-muted-foreground dark:border-zinc-700">
                      служебный
                    </span>
                  )}
                  <span className="ml-1.5 truncate font-mono text-muted-foreground">
                    {row.provider} · {row.model}
                  </span>
                </span>
                <span className="w-12 shrink-0 text-right font-mono tabular-nums text-muted-foreground">
                  {formatDuration(row.durationMs)}
                </span>
                <span className="w-14 shrink-0 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                  {formatTokens(row.totalTokens)}
                </span>
                <span className={cn('w-14 shrink-0 text-right font-semibold', meta.className)}>
                  {meta.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
