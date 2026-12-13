import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, MinusCircle, Stethoscope, XCircle } from 'lucide-react';
import type { ProviderConfig } from '../../types/api';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { reportError } from '../../utils/errorReporter';
import { getErrorMessage } from '../../utils/errors';
import {
  diagnoseLocalEndpoint,
  type LocalDiagnosisReport,
  type LocalDiagnosticStatus,
} from '../../utils/localDiagnostics';
import { LOCAL_DIAGNOSTIC_FIXES, type LocalDiagnosticFixId } from '../../utils/localDiagnosticFixes';

/**
 * Блок «Проверить окружение» для локальной модели.
 *
 * Смысл блока — не показать ещё одну ошибку, а назвать причину: браузер прячет
 * её (CORS и «сервер не запущен» неразличимы), поэтому диагностика идёт шагами и
 * к каждому сбою прикладывает готовую команду. Копирование — единственное
 * действие: пользователь чинит сервер в своём терминале, а не здесь.
 */

/** Тон и иконка шага: один словарь на список и на итоговый цвет карточки. */
const STATUS_ICONS: Record<LocalDiagnosticStatus, React.ComponentType<{ className?: string }>> = {
  ok: CheckCircle2,
  warn: AlertTriangle,
  error: XCircle,
  skip: MinusCircle,
};

const STATUS_TEXT: Record<LocalDiagnosticStatus, string> = {
  ok: 'text-success',
  warn: 'text-warning',
  error: 'text-danger',
  skip: 'text-muted-foreground',
};

/** Рамка карточки зависит от итога: зелёная только когда всё сошлось. */
const FRAME: Record<LocalDiagnosticStatus, string> = {
  ok: 'border-success/25 bg-success/5 dark:border-success/30 dark:bg-success/10',
  warn: 'border-warning/25 bg-warning/5 dark:border-warning/30 dark:bg-warning/10',
  error: 'border-danger/25 bg-danger/5 dark:border-danger/30 dark:bg-danger/10',
  skip: 'border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-900',
};

export const LocalDiagnosticsSection: React.FC<{
  config: ProviderConfig;
  /** Раскрыт ли блок; открытие запускает проверку (в том числе из ошибки «Диагностика»). */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ config, open, onOpenChange }) => {
  const [report, setReport] = useState<LocalDiagnosisReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Свежий конфиг без перезапуска эффекта: правка адреса не должна дёргать сервер
  // на каждый символ — проверку запускает кнопка, а не ввод.
  const configRef = useRef(config);
  configRef.current = config;

  const run = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      const current = configRef.current;
      setReport(await diagnoseLocalEndpoint({ baseUrl: current.baseUrl, model: current.model }));
    } catch (e) {
      // Диагностика не бросает сама; сюда попадает только неожиданное.
      reportError(e, 'settings.local-diagnostics', { silent: true });
      setError(getErrorMessage(e, 'Не удалось проверить окружение локальной модели'));
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    if (open) void run();
  }, [open, run]);

  /** Главная подсказка — у первого сбоя, у которого есть готовое решение. */
  const fixId: LocalDiagnosticFixId | null =
    report?.steps.find(step => step.status !== 'ok' && step.fixId)?.fixId ?? null;
  const fix = fixId ? LOCAL_DIAGNOSTIC_FIXES[fixId] : null;

  return (
    <div
      data-testid="provider-local-diagnostics"
      className={`space-y-2.5 rounded-2xl border p-4 transition-colors ${
        report ? FRAME[report.status] : 'border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-900'
      }`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <span className="flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200">
            <Stethoscope className="h-4 w-4 text-primary" /> Проверить окружение
          </span>
          <p className="mt-0.5 text-2xs leading-snug text-muted-foreground">
            Адрес, протокол, CORS, список моделей и пробный ответ — с готовой командой на каждый сбой.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          data-testid="provider-local-diagnostics-run"
          onClick={() => {
            if (!open) onOpenChange(true);
            else void run();
          }}
          disabled={running}
          className="h-8 shrink-0 gap-1.5 rounded-xl border-zinc-200 bg-white text-xs dark:border-zinc-700 dark:bg-zinc-800"
        >
          <Stethoscope className="h-3.5 w-3.5" />
          {running ? 'Проверяем…' : report ? 'Проверить снова' : 'Проверить окружение'}
        </Button>
      </div>

      {error && (
        <p className="rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15">
          {error}
        </p>
      )}

      {open && !report && !error && (
        <p className="text-2xs text-muted-foreground">Проверяем адрес и сервер…</p>
      )}

      {open && report && (
        <>
          <ol className="space-y-1.5">
            {report.steps.map(step => {
              const Icon = STATUS_ICONS[step.status];
              return (
                <li
                  key={step.id}
                  data-testid={`local-diagnostic-${step.id}`}
                  data-status={step.status}
                  className="flex items-start gap-2 text-2xs leading-snug"
                >
                  <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${STATUS_TEXT[step.status]}`} />
                  <span className="min-w-0">
                    <span className="font-semibold text-zinc-800 dark:text-zinc-200">{step.title}.</span>{' '}
                    <span className="text-zinc-600 dark:text-zinc-300">{step.detail}</span>
                  </span>
                </li>
              );
            })}
          </ol>

          {fix && (
            <div
              data-testid="local-diagnostic-fix"
              className="space-y-1.5 rounded-xl border border-zinc-200 bg-white/80 p-2.5 dark:border-zinc-700 dark:bg-zinc-900/60"
            >
              <p className="text-2xs font-semibold text-zinc-800 dark:text-zinc-200">{fix.summary}</p>
              {fix.commands.map((item, index) => (
                <div
                  key={`${item.target}-${item.command}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-50 px-2 py-1.5 dark:bg-zinc-800"
                >
                  <span className="min-w-0 text-2xs text-muted-foreground">{item.target}</span>
                  <code className="min-w-0 flex-1 truncate font-mono text-2xs text-zinc-700 dark:text-zinc-200">
                    {item.command}
                  </code>
                  <CopyButton
                    text={item.command}
                    iconOnly
                    variant="ghost"
                    ariaLabel={`Скопировать: ${item.command}`}
                    testId={`local-diagnostic-copy-${index}`}
                    className="shrink-0 text-muted-foreground hover:text-zinc-900 dark:hover:text-zinc-100"
                  />
                </div>
              ))}
              <p className="text-2xs leading-snug text-muted-foreground">
                После правки сервера нажмите «Проверить снова» — блок перечитает адрес из поля.
              </p>
            </div>
          )}

          {!fix && report.status === 'ok' && (
            <p className="text-2xs leading-snug text-success">
              Всё сошлось: сервер отвечает, модель на месте. Если рабочий этап всё равно падает — дело
              в модели или промпте, а не в подключении.
            </p>
          )}
        </>
      )}
    </div>
  );
};
