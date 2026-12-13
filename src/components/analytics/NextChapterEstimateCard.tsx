import React, { useEffect, useMemo, useState } from 'react';
import { ANALYTICS, PROMPT, PROSE } from '../icons/semantics';
import { PromptInspectorDialog } from '../workspace/PromptInspectorDialog';
import { Button } from '../ui/button';
import type { Book } from '../../types/book';
import { DEFAULT_GENERATION_CHANNEL } from '../../types/book';
import { resolveFrontierChapterNumber } from '../../hooks/continuousStartPlan';
import { resolveRunStages, stageChannelForRun } from '../../utils/pipelineResolve';
import { resolveChapterWordRange } from '../../utils/chapterVolume';
import { estimateChapterTokens } from '../../utils/tokenEstimate';
import { formatTokens, tokenTitle } from '../../utils/tokenFormat';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useBookStore } from '../../stores/useBookStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { readBookSpend } from '../../utils/bookSpend';
import { readTokenBudget } from '../../utils/bookBudget';
import { countLabel } from '../../utils/pluralize';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

/**
 * Смета следующей главы: верхняя граница входа и ответа по включённым этапам.
 *
 * Это не расход (он в `BookSpendCard`), а оценка «сколько будет стоить ещё одна
 * глава». Считается тем же `estimateChapterTokens`, что мастер настройки, —
 * второго калькулятора нет. Внешние этапы честно помечены как бесплатные.
 */
export const NextChapterEstimateCard: React.FC<{ book: Book }> = ({ book }) => {
  const [inspectStage, setInspectStage] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState(
    book.tokenBudget ? String(book.tokenBudget) : ''
  );
  const setBookTokenBudget = useBookStore(state => state.setBookTokenBudget);
  const byBook = useApiStatsStore(state => state.byBook);
  const hasKeyForProvider = useSettingsStore(state => state.hasKeyForProvider);
  const provider = useSettingsStore(state => state.settings.defaultProvider);
  const hasKey = hasKeyForProvider(provider);
  const spend = readBookSpend(byBook, book.id);
  const budget = readTokenBudget(book, spend);
  const chapterNumber = resolveFrontierChapterNumber(book);

  // Черновик следует за книгой: смена книги или сохранённый бюджет не должны
  // оставлять в поле чужое значение.
  useEffect(() => {
    setBudgetDraft(book.tokenBudget ? String(book.tokenBudget) : '');
  }, [book.id, book.tokenBudget]);

  const saveBudget = () => {
    const raw = budgetDraft.trim();
    if (!raw) {
      setBookTokenBudget(undefined);
      return;
    }
    // Принимаем только целое число: «1.5M»/«1,5 млн» не превращаем в 15.
    if (!/^\d+$/.test(raw)) {
      setBudgetDraft(book.tokenBudget ? String(book.tokenBudget) : '');
      return;
    }
    setBookTokenBudget(Number(raw));
  };

  // Тот же канал, что у прогона: иначе этап в режиме «Чат» при канале API
  // считался бы бесплатным, а на деле уходил провайдеру.
  const runChannel = book.generationConfig?.channel ?? DEFAULT_GENERATION_CHANNEL;
  const stagesForRun = useMemo(
    () =>
      resolveRunStages(book).map(stage =>
        stageChannelForRun(stage, runChannel) === 'external'
          ? { ...stage, mode: 'external' as const }
          : { ...stage, mode: 'api' as const }
      ),
    [book, runChannel]
  );
  const estimate = useMemo(
    () =>
      estimateChapterTokens(
        stagesForRun,
        book,
        resolveChapterWordRange(book),
        hasKey
      ),
    [stagesForRun, book, hasKey]
  );

  const rows = estimate.stages.filter(stage => !stage.free).slice(0, 5);

  return (
    <section
      data-testid="analytics-next-estimate"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-next-estimate-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics-next-estimate-title" className={CARD_TITLE}>
          Смета следующей главы
        </h2>
        <span className={CARD_HINT}>Верхняя граница, не факт расхода</span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <PROMPT className="h-4 w-4" /> Вход
          </div>
          <div className="mt-1 text-base font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatTokens(estimate.input)}
          </div>
          <p className={cn('mt-0.5', CARD_HINT)}>системный + пользовательский промпт</p>
        </div>
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <PROSE className="h-4 w-4" /> Ответ
          </div>
          <div className="mt-1 text-base font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatTokens(estimate.output)}
          </div>
          <p className={cn('mt-0.5', CARD_HINT)}>проза или JSON по типу этапа</p>
        </div>
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <ANALYTICS className="h-4 w-4" /> Итого
          </div>
          <div className="mt-1 text-base font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatTokens(estimate.total)}
          </div>
          <p className={cn('mt-0.5', CARD_HINT)}>{tokenTitle(estimate.total)}</p>
        </div>
      </div>

      {rows.length > 0 && (
        <ul className="divide-y divide-zinc-200/70 text-2xs dark:divide-zinc-800">
          {rows.map(stage => (
            <li key={stage.id}>
              <button
                type="button"
                onClick={() => setInspectStage(stage.id)}
                data-testid={`analytics-estimate-stage-${stage.id}`}
                className="flex w-full items-center justify-between gap-2 py-1.5 text-left hover:text-primary"
                title="Показать блоки промпта"
              >
                <span className="min-w-0 truncate text-zinc-600 dark:text-zinc-300">
                  {stage.label}
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {formatTokens(stage.input)} / {formatTokens(stage.output)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className={CARD_HINT}>
        {estimate.freeStages > 0
          ? `${countLabel(estimate.freeStages, ['этап', 'этапа', 'этапов'])} идёт во внешний чат и не тратит API.`
          : 'Все включённые этапы идут через API.'}
      </p>

      <div className="space-y-1.5 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/30">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Мягкий бюджет книги
          </span>
          <span className="text-2xs tabular-nums text-muted-foreground">
            {budget.budget > 0
              ? `${formatTokens(budget.spent)} / ${formatTokens(budget.budget)}`
              : 'не задан'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            value={budgetDraft}
            inputMode="numeric"
            onChange={event => setBudgetDraft(event.target.value.replace(/[^\d]/g, ''))}
            onBlur={saveBudget}
            onKeyDown={event => {
              if (event.key === 'Enter') saveBudget();
            }}
            placeholder="Например, 500000"
            aria-label="Бюджет книги в токенах"
            className="min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-primary/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <Button variant="outline" size="sm" onClick={saveBudget} className="h-8 rounded-xl text-2xs">
            Сохранить
          </Button>
        </div>
        {budget.budget > 0 && (
          <>
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className={
                  budget.exceeded
                    ? 'h-full rounded-full bg-danger'
                    : 'h-full rounded-full bg-primary'
                }
                style={{ width: `${Math.min(100, Math.round(budget.ratio * 100))}%` }}
              />
            </div>
            <p
              className={
                budget.exceeded
                  ? 'text-2xs leading-snug text-danger dark:text-danger'
                  : 'text-2xs leading-snug text-muted-foreground'
              }
            >
              {budget.exceeded
                ? `Бюджет превышен на ${formatTokens(Math.abs(budget.remaining))} токенов. Прогон не останавливается — это мягкая граница.`
                : `Осталось ${formatTokens(budget.remaining)} токенов. Бюджет мягкий: предупреждает, но не блокирует.`}
            </p>
          </>
        )}
      </div>

      <PromptInspectorDialog
        open={inspectStage !== null}
        onOpenChange={open => {
          if (!open) setInspectStage(null);
        }}
        book={book}
        stageId={inspectStage}
        chapterNumber={chapterNumber}
      />
    </section>
  );
};
