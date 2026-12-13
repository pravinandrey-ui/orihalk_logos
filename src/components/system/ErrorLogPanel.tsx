import React from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { Badge } from '../ui/badge';
import { clearErrorLog } from '../../utils/errorReporter';
import { useErrorLogEntries } from '../../hooks/useErrorLogEntries';
import { showSuccess } from '../../utils/toast';
import { formatAbsoluteDateTime, formatRelativeTime } from '../../utils/time';

/**
 * «Журнал ошибок» — встроенная панель раздела «Настройки».
 *
 * Зачем: деградации (ИИ-часть недоступна, миграция не удалась, отложенная
 * запись не прошла) раньше жили только в консоли. Здесь пользователь видит
 * последние 50 записей с кодом ошибки и местом — и может скопировать отчёт.
 *
 * Панель инлайн, без модалки: журнал — это состояние, а не действие, и держать
 * его в диалоге значило прятать единственный след сбоя за лишним кликом.
 * Данные берутся из `sessionStorage` (кольцевой буфер), сети не требуется.
 */

const CODE_LABELS: Record<string, string> = {
  aborted: 'отмена',
  auth: 'доступ',
  network: 'сеть',
  quota: 'лимит',
  storage: 'хранилище',
  validation: 'формат',
  parse: 'разбор',
  unknown: 'сбой',
};

export const ErrorLogPanel: React.FC = () => {
  const entries = useErrorLogEntries();

  /** Отчёт для поддержки: одна строка на запись, время в ISO. */
  const reportText =
    entries
      .map(
        entry =>
          `[${new Date(entry.at).toISOString()}] ${entry.scope} (${entry.code}): ${entry.message}`
      )
      .join('\n') || 'Журнал пуст';

  return (
    <section
      data-testid="error-log-panel"
      className="flex flex-col rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-warning/10 p-2 text-warning dark:bg-warning/15">
          <AlertTriangle className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-zinc-100">
            Журнал ошибок
            {entries.length > 0 && (
              <Badge variant="warning" className="px-1.5 py-0 text-2xs">
                {entries.length}
              </Badge>
            )}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Последние 50 сбоев и деградаций в этой вкладке. Журнал очищается сам при закрытии
            вкладки; данные книг он не затрагивает.
          </p>
        </div>
      </header>

      <div className="mt-4 max-h-80 overflow-y-auto scrollbar-soft">
        {entries.length === 0 ? (
          <p
            data-testid="error-log-empty"
            className="rounded-2xl border border-zinc-200 bg-zinc-50/70 px-4 py-6 text-center text-xs text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900/50"
          >
            Пока пусто — за эту сессию ошибок не было.
          </p>
        ) : (
          <ul className="space-y-2" data-testid="error-log-list">
            {[...entries].reverse().map(entry => (
              <li
                key={entry.id}
                className="rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
              >
                <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
                  <Badge
                    variant="outline"
                    className="rounded-md border-warning/30 bg-warning/10 px-1.5 py-0 text-2xs font-semibold uppercase tracking-wide text-warning"
                  >
                    {CODE_LABELS[entry.code] ?? entry.code}
                  </Badge>
                  <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-2xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    {entry.scope}
                  </code>
                  <span title={formatAbsoluteDateTime(entry.at)}>{formatRelativeTime(entry.at)}</span>
                </div>
                <p className="mt-1.5 text-xs leading-snug text-zinc-700 dark:text-zinc-200">
                  {entry.message}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
        <CopyButton
          text={reportText}
          disabled={entries.length === 0}
          testId="error-log-copy"
        />
        <Button
          variant="ghost"
          onClick={() => {
            clearErrorLog();
            showSuccess('Журнал очищен');
          }}
          disabled={entries.length === 0}
          className="gap-1.5 rounded-xl text-xs text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          <Trash2 className="h-3.5 w-3.5" /> Очистить
        </Button>
      </div>
    </section>
  );
};
