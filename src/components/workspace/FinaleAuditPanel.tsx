import React, { useEffect, useState } from 'react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Textarea } from '../ui/textarea';
import { FinaleAuditResult, FinaleMode, FINALE_MODE_LABELS } from '../../types/finale';
import { cn } from '@/lib/utils';
import {
  CheckCircle2,
  Cpu,
  Globe,
  Link2Off,
  MoreHorizontal,
  RefreshCw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { FinaleRiskList } from './FinaleRiskList';
import { FinaleCompletionBlock } from './FinaleCompletionBlock';
import { askConfirm } from '../../utils/confirmAction';

interface FinaleAuditPanelProps {
  result: FinaleAuditResult;
  mode: FinaleMode;
  /** ИИ-часть финализации выключена или недоступна — показан только локальный отчёт. */
  llmUnavailable?: boolean;
  /** Идёт повторный аудит или запись статусов. */
  busy?: boolean;
  /**
   * Оставить выбранные линии крючками на продолжение (`abandoned` + причина).
   * Ручного «закрыть» здесь нет: закрытие фиксирует Хранитель мира по тексту.
   */
  onMarkHooked: (names: string[], reason: string) => void;
  /** Прогнать этап «Мир» по последней написанной главе (там и случится развязка). */
  onRunWorldStage?: () => void;
  /** Пересчитать аудит. */
  onReaudit: () => void;
  /** Вернуться к плану завершения — добавить ещё глав. */
  onRefinalize: () => void;
  /** Закрыть шаг аудита. */
  onClose: () => void;
  /** Когда книга помечена завершённой (флаг живёт в документе книги). */
  completedAt?: number;
  /** Отметить книгу завершённой: открывает саммари и продолжение в проектах. */
  onMarkCompleted?: () => void;
  /** Снять отметку завершённости. */
  onClearCompleted?: () => void;
  /**
   * Финал написан. Блок «Отметить книгу завершённой» показывается **только**
   * тогда: до финала его нет вовсе, а не «есть, но с предупреждением».
   */
  finaleWritten?: boolean;
}

/**
 * Отчёт «Аудит финала»: индекс целостности, открытые линии и риски, сгруппированные
 * по уровню.
 *
 * Закрытие арки здесь не проставляется вручную — это делает Хранитель мира по
 * тексту главы. Пользователь выбирает между двумя честными путями: прогнать
 * «Мир» по главе с развязкой (и получить факт закрытия) или оставить линию
 * крючком на продолжение (и записать причину).
 */
export const FinaleAuditPanel: React.FC<FinaleAuditPanelProps> = ({
  result,
  mode,
  llmUnavailable,
  busy,
  onMarkHooked,
  onRunWorldStage,
  onReaudit,
  onRefinalize,
  onClose,
  completedAt,
  onMarkCompleted,
  onClearCompleted,
  finaleWritten = false,
}) => {
  const openThreads = result.openThreads;

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hookMode, setHookMode] = useState(false);
  const [hookReason, setHookReason] = useState('');
  useEffect(() => {
    setSelected(new Set(openThreads.map(thread => thread.name)));
    setHookMode(false);
    setHookReason('');
  }, [result, openThreads]);

  const toggle = (name: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const selectedNames = openThreads.map(t => t.name).filter(name => selected.has(name));

  /**
   * Причины, по которым аудит не пройден. Они же — текст подтверждения: автор
   * завершает книгу, зная, что осталось незакрытым.
   */
  const criticalRisks = result.risks.filter(risk => risk.severity === 'critical').length;
  const completionReasons: string[] = [];
  if (openThreads.length > 0) completionReasons.push(`Открытых линий: ${openThreads.length}`);
  if (criticalRisks > 0) completionReasons.push(`Критических замечаний: ${criticalRisks}`);

  /** Завершение книги: при непройденном аудите — подтверждение с причинами. */
  const handleMarkCompleted = async () => {
    if (!onMarkCompleted) return;
    if (!result.passed) {
      const confirmed = await askConfirm({
        title: 'Финал не прошёл аудит',
        description:
          completionReasons.length > 0
            ? `Финал не прошёл аудит: ${completionReasons
                .join(', ')
                .toLowerCase()}. Отметить книгу завершённой?`
            : 'Финал не прошёл аудит. Отметить книгу завершённой?',
        confirmLabel: 'Отметить завершённой',
      });
      if (!confirmed) return;
    }
    onMarkCompleted();
  };

  const scoreClass =
    result.logicalScore >= 80
      ? 'text-success'
      : result.logicalScore >= 50
      ? 'text-warning'
      : 'text-danger';

  return (
    <div className="space-y-4">
      {/* Индекс целостности финала */}
      <div className="flex items-center justify-between rounded-2xl border border-zinc-200/80 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            Индекс целостности финала
            <Badge
              variant="outline"
              className={cn(
                'shrink-0 rounded-lg text-2xs font-bold',
                result.passed
                  ? 'border-success/25 text-success'
                  : 'border-warning/25 text-warning'
              )}
            >
              {result.passed ? 'пройдено' : 'есть замечания'}
            </Badge>
          </div>
          <p className="mt-0.5 text-2xs leading-snug text-muted-foreground">
            Тип финала: «{FINALE_MODE_LABELS[mode]}» · закрыто линий: {result.closedCount} ·
            открыто: {openThreads.length}
          </p>
        </div>
        <span className={cn('shrink-0 text-2xl font-black tabular-nums', scoreClass)}>
          {result.logicalScore}%
        </span>
      </div>

      {/* Вердикт аудитора */}
      {result.verdict && (
        <div className="rounded-2xl border border-primary/25 bg-primary/10 p-3.5 dark:border-primary/30 dark:bg-primary/15">
          <div className="mb-1 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-primary dark:text-primary">
            <Sparkles className="h-3.5 w-3.5" />
            Вердикт аудитора
          </div>
          <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-200">
            {result.verdict}
          </p>
        </div>
      )}

      {llmUnavailable && (
        <div className="flex items-start gap-2 rounded-2xl border border-info/25 bg-info/10 p-3 text-2xs leading-snug text-info dark:border-info/30 dark:bg-info/15 dark:text-info">
          <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-info dark:text-info" />
          <span>
            Показан только локальный отчёт. ИИ-оценка логичности недоступна без ключа API или
            выключена настройкой «ИИ-аудит финала».
          </span>
        </div>
      )}

      {/* Открытые линии */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Открытые линии ({openThreads.length})
          </span>
          {openThreads.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setSelected(
                  selected.size === openThreads.length
                    ? new Set()
                    : new Set(openThreads.map(t => t.name))
                )
              }
              className="text-2xs text-primary underline dark:text-primary"
            >
              {selected.size === openThreads.length ? 'Снять все' : 'Отметить все'}
            </button>
          )}
        </div>

        {openThreads.length === 0 ? (
          <div className="flex items-center gap-2 rounded-2xl border border-success/25 bg-success/10 p-3.5 text-xs text-success dark:border-success/30 dark:bg-success/15 dark:text-success">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
            <span>Открытых сюжетных линий нет — все арки закрыты.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {openThreads.map((thread, idx) => {
              const isIntentionallyOpen = thread.verdict === 'intentionally_open';
              return (
                <label
                  key={`${thread.name}-${idx}`}
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3 transition-colors',
                    isIntentionallyOpen
                      ? 'border-zinc-200/80 bg-white dark:border-zinc-800 dark:bg-zinc-900/60'
                      : 'border-warning/25 bg-warning/10 dark:border-warning/30 dark:bg-warning/15'
                  )}
                >
                  <Checkbox
                    checked={selected.has(thread.name)}
                    onCheckedChange={() => toggle(thread.name)}
                    className="mt-0.5 shrink-0"
                    aria-label={`Выбрать линию ${thread.name}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                        {thread.name}
                      </span>
                      <Badge
                        variant="outline"
                        className="rounded-lg border-zinc-300 text-2xs font-bold text-zinc-600 dark:border-zinc-600 dark:text-zinc-300"
                      >
                        {thread.status}
                      </Badge>
                      {isIntentionallyOpen && (
                        <Badge
                          variant="outline"
                          className="rounded-lg border-zinc-300 text-2xs font-bold text-muted-foreground dark:border-zinc-600 dark:text-muted-foreground"
                        >
                          намеренно открыта
                        </Badge>
                      )}
                      {typeof thread.resolutionChapter === 'number' && thread.resolutionChapter > 0 && (
                        <Badge
                          variant="outline"
                          className="rounded-lg border-zinc-300 text-2xs font-bold text-muted-foreground dark:border-zinc-600 dark:text-muted-foreground"
                        >
                          план: глава {thread.resolutionChapter}
                        </Badge>
                      )}
                    </span>
                    {thread.note && (
                      <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                        {thread.note}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Риски по уровням */}
      <FinaleRiskList risks={result.risks} />
      {result.risks.length === 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-success/25 bg-success/10 p-3.5 text-xs text-success dark:border-success/30 dark:bg-success/15 dark:text-success">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
          <span>Рисков не обнаружено — финал выглядит целостным.</span>
        </div>
      )}

      {/* Крючок: осознанно оставляем линию открытой, с причиной. Блок появляется,
          когда выбрана хотя бы одна линия — до этого решения нет. */}
      {hookMode && selectedNames.length > 0 && (
        <div
          data-dialog-guard
          data-testid="finale-hook-block"
          className="space-y-2 rounded-2xl border border-primary/25 bg-primary/5 p-3.5 dark:border-primary/30 dark:bg-primary/10"
        >
          <div className="text-2xs font-semibold uppercase tracking-wider text-primary dark:text-primary">
            Крючок на продолжение ({selectedNames.length})
          </div>
          <Textarea
            value={hookReason}
            onChange={e => setHookReason(e.target.value)}
            rows={2}
            placeholder="Почему линия остаётся открытой: завязка для следующей книги"
            aria-label="Причина крючка"
            className="rounded-xl text-xs"
          />
          <p className="text-2xs leading-snug text-muted-foreground">
            Причина попадёт в Библию как «как закрыта» и станет видна всем агентам. Глава закрытия
            не пишется — развязки в тексте не было.
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={busy || selectedNames.length === 0}
              onClick={() => {
                onMarkHooked(selectedNames, hookReason.trim());
                setHookMode(false);
                setHookReason('');
              }}
              className="gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Link2Off className="h-3.5 w-3.5" />
              Оставить крючком
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setHookMode(false);
                setHookReason('');
              }}
              className="rounded-xl text-xs"
            >
              Отмена
            </Button>
          </div>
        </div>
      )}

      {/* Отметка завершённости — решение о книге, а не о финале: только в аудите
          и только когда финал написан. До финала блока нет вовсе. */}
      {finaleWritten && (onMarkCompleted || onClearCompleted) && (
        <FinaleCompletionBlock
          passed={result.passed}
          completedAt={completedAt}
          reasons={completionReasons}
          busy={busy}
          onMarkCompleted={() => void handleMarkCompleted()}
          onClearCompleted={onClearCompleted}
        />
      )}

      {/*
        Действия сводятся к трём: «Перепроверить», «Закрыть» и меню «…».
        Раньше внизу стояло пять кнопок — склад, в котором «Поправить план» и
        «Перепроверить» конкурировали за одно и то же решение.
      */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-3 dark:border-zinc-800/80">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onReaudit}
            disabled={busy}
            data-testid="finale-audit-recheck"
            className="gap-1.5 rounded-xl text-xs"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
            Перепроверить
          </Button>
          {openThreads.length > 0 && (
            <Button
              size="sm"
              disabled={busy || selectedNames.length === 0 || hookMode}
              onClick={() => setHookMode(true)}
              variant="outline"
              data-testid="finale-audit-hook-open"
              className="gap-1.5 rounded-xl border-primary/30 text-xs font-semibold text-primary"
            >
              <Link2Off className="h-3.5 w-3.5" />
              Оставить крючком ({selectedNames.length})
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            data-testid="finale-audit-close"
            className="rounded-xl text-xs"
          >
            Закрыть
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Другие действия аудита"
                data-testid="finale-audit-more"
                className="h-7 w-7 rounded-xl text-muted-foreground"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 rounded-xl">
              <DropdownMenuItem
                onSelect={onRefinalize}
                disabled={busy}
                data-testid="finale-audit-refinalize"
                className="gap-1.5 text-xs"
              >
                <Wand2 className="h-3.5 w-3.5 text-primary" />
                Поправить план завершения
              </DropdownMenuItem>
              {onRunWorldStage && (
                <DropdownMenuItem
                  onSelect={onRunWorldStage}
                  disabled={busy}
                  data-testid="finale-audit-run-world"
                  className="gap-1.5 text-xs"
                >
                  <Globe className="h-3.5 w-3.5 text-info" />
                  Прогнать «Мир»
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
};
