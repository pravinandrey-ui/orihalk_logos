import React from 'react';
import { AlertTriangle, ArrowUpRight, Ruler, Scissors } from 'lucide-react';
import { cn } from '@/lib/utils';
import { emitAppCommand } from '../../utils/commandBus';
import type { PromptIssue, PromptSystemSource } from '../../utils/promptAudit';

export interface PromptAuditBannerProps {
  issues: PromptIssue[];
  /** Откуда взят системный промпт — от него зависит кнопка перехода. */
  systemSource?: PromptSystemSource;
  /** Заголовок панели (в мастерской он свой). */
  title?: string;
  className?: string;
}

/**
 * Панель замечаний аудита промпта: не блокирует работу, а показывает, что
 * расходится с настройками книги, и ведёт к источнику правки.
 *
 * Переходы — через шину команд: «Агенты» и «Пайплайны» открываются deep-link'ом,
 * объём — диалогом «Объём и число глав» в рабочей зоне.
 */
export const PromptAuditBanner: React.FC<PromptAuditBannerProps> = ({
  issues,
  systemSource = 'agent-default',
  title = 'Аудит промпта',
  className,
}) => {
  if (issues.length === 0) return null;

  const openAgents = () => emitAppCommand({ type: 'open-agent-tab', tab: 'agents' });
  const openPipelines = () => emitAppCommand({ type: 'open-agent-tab', tab: 'pipelines' });
  const openVolume = () => emitAppCommand({ type: 'open-volume-settings' });

  const sourceLabel =
    systemSource === 'override'
      ? 'override книги'
      : systemSource === 'custom-agent'
        ? 'свой агент'
        : 'дефолт агента';

  return (
    <div
      data-testid="prompt-audit-banner"
      className={cn(
        'space-y-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 dark:border-warning/35 dark:bg-warning/15',
        className
      )}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning dark:text-warning" />
        <div className="min-w-0 flex-1">
          <p className="text-2xs font-semibold text-warning dark:text-warning">
            {title} · {sourceLabel}
          </p>
          <p className="mt-0.5 text-2xs leading-snug text-warning/90 dark:text-warning/90">
            Предупреждения не блокируют копирование: поправьте источник, если цифры или текст
            расходятся с книгой.
          </p>
        </div>
      </div>

      <ul className="space-y-2">
        {issues.map((issue, index) => (
          <li
            key={`${issue.code}-${issue.section}-${index}`}
            className="rounded-xl border border-warning/25 bg-white/70 p-2.5 dark:border-warning/25 dark:bg-zinc-950/40"
          >
            <div className="flex items-start gap-2">
              {issue.code === 'word-range-mismatch' ? (
                <Ruler className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              ) : issue.code === 'ui-noise' ? (
                <Scissors className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-2xs leading-snug text-zinc-700 dark:text-zinc-200">
                  {issue.message}
                </p>
                {issue.fragment && (
                  <p className="truncate font-mono text-2xs text-muted-foreground dark:text-muted-foreground">
                    {issue.fragment}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {issue.code === 'word-range-mismatch' ? (
                    <>
                      <button
                        type="button"
                        onClick={openVolume}
                        data-testid="prompt-audit-fix-volume"
                        className="inline-flex items-center gap-1 rounded-lg bg-warning/15 px-2 py-0.5 text-2xs font-semibold text-warning transition-colors hover:bg-warning/25"
                      >
                        Изменить объём <ArrowUpRight className="h-3 w-3" />
                      </button>
                      {systemSource === 'override' && (
                        <button
                          type="button"
                          onClick={openPipelines}
                          className="rounded-lg px-2 py-0.5 text-2xs font-medium text-zinc-600 transition-colors hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
                        >
                          Открыть Пайплайны (снять override)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={openAgents}
                        className="rounded-lg px-2 py-0.5 text-2xs font-medium text-zinc-600 transition-colors hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
                      >
                        Открыть Агенты
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={systemSource === 'override' ? openPipelines : openAgents}
                      className="inline-flex items-center gap-1 rounded-lg bg-warning/15 px-2 py-0.5 text-2xs font-semibold text-warning transition-colors hover:bg-warning/25"
                    >
                      Открыть источник <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};
