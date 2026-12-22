import React from 'react';
import { AlertTriangle, RotateCcw, BookOpen } from 'lucide-react';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { cn } from '@/lib/utils';
import { reportError } from '../../utils/errorReporter';
import { isDynamicImportError } from '../../utils/lazyWithRetry';

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  /**
   * `app` — полноэкранный фолбэк на всю рабочую область (по умолчанию).
   * `panel` — компактный фолбэк для одной панели/вкладки: остальной каркас живёт.
   */
  variant?: 'app' | 'panel';
  /** Метка места сбоя для журнала ошибок (`workspace.editor`, `dialogs`…). */
  scope?: string;
  /** Дополнительный обработчик (аналитика/диагностика) — вызывается после записи в журнал. */
  onError?: (error: Error, info: React.ErrorInfo) => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

/**
 * Граница ошибок React (класс — обязателен для `componentDidCatch`). Ловит
 * исключения отрисовки в дочернем дереве и показывает экран восстановления
 * вместо «белого экрана», когда React размонтирует всё приложение.
 *
 * Ошибка не «съедается»: она пишется в консоль и в `data-*` — для отладки.
 * Кнопка «Перезагрузить» перезапускает приложение, «Открыть список книг»
 * возвращает на корневой маршрут.
 */
export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // `silent`: пользователю уже показан экран восстановления с деталями —
    // тост был бы дублем. В журнал запись обязательна: иначе сбой отрисовки
    // виден только тому, кто открыл консоль.
    reportError(error, this.props.scope ?? `react.boundary.${this.props.variant ?? 'app'}`, {
      silent: true,
    });
    this.props.onError?.(error, info);
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleOpenBooks = () => {
    this.handleReset();
    window.location.assign('/');
  };

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const isPanel = this.props.variant === 'panel';
    const chunkError = isDynamicImportError(error);

    return (
      <div
        data-testid="app-error-boundary"
        className={cn(
          'flex h-full w-full items-center justify-center p-4',
          isPanel ? 'min-h-[240px]' : 'min-h-screen bg-background'
        )}
      >
        <div
          className={cn(
            'w-full border border-zinc-200/80 bg-card shadow-sm dark:border-zinc-800',
            isPanel ? 'max-w-md rounded-2xl p-5' : 'max-w-lg rounded-2xl p-6 sm:p-8'
          )}
        >
          <div className="flex items-start gap-3">
            <div className="shrink-0 rounded-2xl bg-danger/10 p-2.5 text-danger dark:bg-danger/15 dark:text-danger">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1
                className={cn(
                  'font-bold text-zinc-900 dark:text-zinc-100',
                  isPanel ? 'text-sm' : 'text-lg'
                )}
              >
                Что-то пошло не так
              </h1>
              <p className="mt-1 text-xs leading-snug text-muted-foreground dark:text-muted-foreground">
                {chunkError
                  ? 'Не удалось загрузить раздел — возможно, приложение обновилось, пока вкладка была открыта. Перезагрузите страницу, книги сохранены.'
                  : isPanel
                    ? 'Этот раздел не удалось отрисовать. Остальное приложение продолжает работать.'
                    : 'Приложение столкнулось с непредвиденной ошибкой. Данные книг сохранены — можно перезагрузить страницу или вернуться к списку книг.'}
              </p>
            </div>
          </div>

          <details className="mt-4 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
            <summary className="cursor-pointer px-3 py-2 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
              Детали ошибки
            </summary>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap border-t border-zinc-200 px-3 py-2 font-mono text-2xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
              {error.message}
              {error.stack ? `\n\n${error.stack}` : ''}
            </pre>
          </details>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Button
              onClick={this.handleReload}
              className="gap-1.5 rounded-xl bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Перезагрузить
            </Button>
            <Button
              variant="outline"
              onClick={this.handleOpenBooks}
              className="gap-1.5 rounded-xl text-xs"
            >
              <BookOpen className="h-3.5 w-3.5" /> Открыть список книг
            </Button>
            {/* Отчёт для поддержки: имя, сообщение и стек. */}
            <CopyButton
              text={`${error.name}: ${error.message}${error.stack ? `\n\n${error.stack}` : ''}`}
              variant="ghost"
              label="Скопировать отчёт"
              className="text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200"
            />
            {isPanel && (
              <Button
                variant="ghost"
                onClick={this.handleReset}
                className="rounded-xl text-xs text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                Попробовать снова
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
