import React from 'react';
import { Badge } from '../ui/badge';
import { SegmentedControl } from '../ui/segmented-control';
import { CollapsibleSection } from '../ui/collapsible-section';
import { chaptersGenitive } from '../../utils/pluralize';
import { FINALE_MODE_LABELS, FinaleMode, FinalePlanResult } from '../../types/finale';
import { cn } from '@/lib/utils';
import { AlertCircle, CheckCircle2, ChevronDown, Sparkles } from 'lucide-react';

/** Что применяем: планы и главы или только план завершения. */
export type FinaleApplyMode = 'full' | 'plan';

interface FinalePlanStepProps {
  plan: FinalePlanResult;
  mode: FinaleMode;
  maxOpenThreads: number;
  /**
   * Одно решение о применении вместо двух чекбоксов: «планы и главы» или
   * «только план». Сокращение книги, если план его предлагает, остаётся
   * отдельной галочкой — это единственный необратимый шаг.
   */
  applyMode: FinaleApplyMode;
  onApplyModeChange: (value: FinaleApplyMode) => void;
  shrink: boolean;
  onShrinkChange: (value: boolean) => void;
  /** Число глав после сокращения — диалог считает его из факта книги. */
  targetCount: number;
  /** Написано W из T глав: плашка «финал впереди» строится по фактам. */
  written: number;
  targetChapterCount: number;
  /** На чём основана полнота: линии или главы. */
  basis: 'lines' | 'chapters';
  /** «Предложить снова» — план не предложен, но составить его можно. */
  onRetry?: () => void;
  /** «Составить в чате» — второй канал того же задания. */
  onComposeInChat?: () => void;
  retryDisabled?: boolean;
}

/**
 * Шаг «План» диалога финализации — компактно и по решениям.
 *
 * Было: простыня — полнота, вердикт, все линии (включая «как есть»), все главы
 * (включая «как есть»), два чекбокса применения, развёрнутые рекомендации.
 * Стало: сверху факт, затем полнота и вердикт **от приложения**, затем только
 * то, что требует решения: открытые линии, `new`/`changed` главы, один сегмент
 * применения и свёрнутые рекомендации.
 */
export const FinalePlanStep: React.FC<FinalePlanStepProps> = ({
  plan,
  mode,
  maxOpenThreads,
  applyMode,
  onApplyModeChange,
  shrink,
  onShrinkChange,
  targetCount,
  written,
  targetChapterCount,
  basis,
  onRetry,
  onComposeInChat,
  retryDisabled,
}) => {
  // Только то, что требует решения: закрытые линии — счётчиком, «как есть» не
  // печатаем вовсе.
  const openThreads = plan.threads.filter(thread => thread.verdict !== 'resolved');
  const closedCount = plan.threads.length - openThreads.length;
  const chapters = plan.chapters.filter(chapter => chapter.kind !== 'existing');
  const finaleAhead = written < Math.max(1, targetChapterCount);

  return (
    <div className="space-y-3">
      {/* Факт первым: план можно составить заранее, но цифры — от приложения. */}
      {finaleAhead && (
        <div
          data-testid="finale-plan-ahead"
          className="flex items-start gap-2 rounded-2xl border border-info/25 bg-info/10 p-3 text-2xs leading-relaxed text-info dark:border-info/30 dark:bg-info/15 dark:text-info"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Написано {written} из {targetChapterCount} {chaptersGenitive(targetChapterCount)} — финал
            впереди. План можно составить заранее.
          </span>
        </div>
      )}

      {/* «План не предложен» — отдельное состояние, а не пустая кнопка. */}
      {plan.empty && (
        <div
          data-testid="finale-plan-empty"
          className="space-y-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-2xs leading-relaxed text-warning dark:border-warning/35 dark:bg-warning/15 dark:text-warning"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              План не предложен: модель не назвала ни одной главы завершения. Составьте его заново —
              через API или в чате.
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                disabled={retryDisabled}
                data-testid="finale-plan-retry"
                className="font-semibold text-warning underline-offset-2 hover:underline disabled:opacity-50 dark:text-warning"
              >
                Предложить снова
              </button>
            )}
            {onComposeInChat && (
              <button
                type="button"
                onClick={onComposeInChat}
                data-testid="finale-plan-chat"
                className="font-semibold text-warning underline-offset-2 hover:underline dark:text-warning"
              >
                Составить в чате
              </button>
            )}
          </div>
        </div>
      )}

      {/* Полнота «план ↔ факт»: основание названо — иначе 100% врёт на пустой книге. */}
      <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
              Полнота плана ↔ факта
            </div>
            <p className="mt-0.5 text-2xs text-muted-foreground">
              {basis === 'lines' ? 'по линиям' : 'по главам'} · тип финала «
              {FINALE_MODE_LABELS[mode]}» · допуск открытых: {mode === 'closed' ? 0 : maxOpenThreads}
            </p>
          </div>
          <span
            data-testid="finale-plan-completeness"
            className={cn(
              'shrink-0 text-2xl font-black tabular-nums',
              plan.completeness >= 80
                ? 'text-success'
                : plan.completeness >= 50
                ? 'text-warning'
                : 'text-danger'
            )}
          >
            {plan.completeness}%
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${plan.completeness}%` }}
          />
        </div>
      </div>

      {/* Вердикт: первая строка — факт от приложения, вторая — текст модели. */}
      {plan.verdict && (
        <div
          data-testid="finale-plan-verdict"
          className="rounded-2xl border border-primary/25 bg-primary/10 p-3.5 text-xs leading-relaxed text-zinc-700 dark:border-primary/30 dark:bg-primary/15 dark:text-zinc-200"
        >
          {plan.verdict}
        </div>
      )}

      {/* Оценка линий: закрытые — одной строкой-счётчиком, открытые — списком. */}
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-3 px-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Оценка линий
          </span>
          {closedCount > 0 && (
            <span
              data-testid="finale-plan-closed-count"
              className="flex items-center gap-1 text-2xs text-success dark:text-success"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> закрыто: {closedCount}
            </span>
          )}
        </div>

        {openThreads.length === 0 ? (
          <p className="rounded-2xl bg-zinc-50 p-3 text-center text-xs text-muted-foreground dark:bg-zinc-800/40">
            {plan.threads.length === 0
              ? 'Сюжетных линий не найдено — полнота считается по главам.'
              : 'Все линии уже закрыты.'}
          </p>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800">
            {openThreads.map((thread, idx) => (
              <div
                key={`${thread.name}-${idx}`}
                className={cn(
                  'flex items-start justify-between gap-3 px-3 py-2',
                  idx > 0 && 'border-t border-zinc-100 dark:border-zinc-800/80'
                )}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                    {thread.name}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
                    <span>статус: {thread.status}</span>
                    {typeof thread.resolutionChapter === 'number' && thread.resolutionChapter > 0 && (
                      <span>глава закрытия: {thread.resolutionChapter}</span>
                    )}
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    'shrink-0 rounded-lg text-2xs font-bold',
                    thread.verdict === 'to_close'
                      ? 'border-warning/25 bg-warning/10 text-warning dark:bg-warning/15 dark:text-warning'
                      : 'border-zinc-300 bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300'
                  )}
                >
                  {thread.verdict === 'to_close' ? 'к закрытию' : 'намеренно открыта'}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Предложения по главам: только новые и меняющиеся. */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Предложения по главам{chapters.length > 0 ? ` (${chapters.length})` : ''}
          </span>
          {plan.chapterCountDelta !== 0 && (
            <Badge
              variant="outline"
              className={cn(
                'rounded-lg text-2xs font-bold',
                plan.chapterCountDelta > 0
                  ? 'border-primary/25 text-primary dark:text-primary'
                  : 'border-warning/25 text-warning'
              )}
            >
              {plan.chapterCountDelta > 0 ? '+' : ''}
              {plan.chapterCountDelta} к числу глав
            </Badge>
          )}
        </div>

        {chapters.length === 0 ? (
          <p className="rounded-2xl bg-zinc-50 p-3 text-center text-xs text-muted-foreground dark:bg-zinc-800/40">
            Новых и изменяемых глав не предложено.
          </p>
        ) : (
          <div className="space-y-1.5">
            {chapters.map((chapter, idx) => (
              <div
                key={`${chapter.number}-${idx}`}
                className="rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                    Глава {chapter.number} — {chapter.title || 'без названия'}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      'shrink-0 rounded-lg text-2xs font-bold uppercase',
                      chapter.kind === 'new'
                        ? 'border-primary/25 text-primary dark:text-primary'
                        : 'border-warning/25 text-warning'
                    )}
                  >
                    {chapter.kind === 'new' ? 'новая' : 'меняется'}
                  </Badge>
                </div>
                {chapter.plan && (
                  <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-muted-foreground">
                    {chapter.plan}
                  </p>
                )}
                {chapter.closes.length > 0 && (
                  <p className="mt-1.5 text-2xs text-primary dark:text-primary">
                    Закрывает: {chapter.closes.join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Одно решение о применении: сегмент вместо двух чекбоксов. */}
      <div className="space-y-1.5 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
        <div className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Применить
        </div>
        <SegmentedControl<FinaleApplyMode>
          value={applyMode}
          onChange={onApplyModeChange}
          ariaLabel="Что применить из плана"
          size="sm"
          testId="finale-apply-mode"
          options={[
            { id: 'full', label: 'планы и главы', testId: 'finale-apply-mode-full' },
            { id: 'plan', label: 'только план', testId: 'finale-apply-mode-plan' },
          ]}
        />
        <p className="text-2xs leading-snug text-muted-foreground">
          {applyMode === 'full'
            ? 'Обновит планы и заголовки, добавит недостающие главы завершения.'
            : 'Сохранит план в книге как решение: главы и их планы не меняются.'}
        </p>

        {plan.chapterCountDelta < 0 && (
          <label className="flex items-start gap-2.5 rounded-xl border border-warning/25 bg-warning/10 p-2.5 dark:border-warning/30 dark:bg-warning/15">
            <input
              type="checkbox"
              checked={shrink}
              onChange={event => onShrinkChange(event.target.checked)}
              className="mt-0.5"
              data-testid="finale-apply-shrink"
            />
            <span className="text-xs text-zinc-700 dark:text-zinc-300">
              Сократить книгу до {targetCount} {chaptersGenitive(targetCount)}
              <span className="block text-2xs text-muted-foreground">
                Главы с написанным текстом сохраняются — удаляются только пустые.
              </span>
            </span>
          </label>
        )}
      </div>

      {/* Рекомендации — свёрнуты: это справка, а не решение шага. */}
      {plan.suggestions.length > 0 && (
        <CollapsibleSection
          defaultOpen={false}
          appearance="plain"
          header={
            <span className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Рекомендации ({plan.suggestions.length})
            </span>
          }
        >
          <ul className="space-y-1 text-xs text-zinc-600 dark:text-muted-foreground">
            {plan.suggestions.map((item, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </CollapsibleSection>
      )}
    </div>
  );
};
