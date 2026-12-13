/**
 * Панель работы с набором: промпт, ответ модели и действия.
 *
 * Три правила шага:
 *  1. **Промпт — транспорт.** Его держит `ChatPromptBlock`: название, объём,
 *     акцентная кнопка «Скопировать» без раскрытия тела.
 *  2. **Вставка разбирает сразу.** Ответ модели приходит целиком, поэтому
 *     `onPaste` отдаёт его на приём без нажатия кнопки; «Принять ответ» остаётся
 *     для ручной правки и браузеров, где вставка перехватывается. При ошибке
 *     текст остаётся в поле, причина — инлайном (`dialogGuard`).
 *  3. **Разобранный набор только читается.** У него нет ни поля ответа, ни
 *     запуска: он показывает свои результаты и прочитанный промпт.
 */
import React from 'react';
import { ChatPromptBlock } from '@/components/external/ChatPromptBlock';
import { CopyButton } from '@/components/ui/copy-button';
import { ERROR, STOP, UNDO, WARNING } from '@/components/icons/semantics';
import { Button } from '@/components/ui/button';
import { focusRingInsetClass } from '@/components/ui/selection';
import { cn } from '@/lib/utils';
import type {
  ImportChannel,
  ImportIssue,
  ImportIssueDecision,
  ImportStatus,
  ImportWindow,
  ImportWindowResult,
} from '../../../../../types/bookImport';
import {
  META_WINDOW_PANEL_TITLE,
  chaptersRangeLabel,
  windowLabel,
  windowPromptLabel,
  windowWaitingLabel,
} from '../../../../../utils/bookImport/labels';
import { AnalysisIssues } from './AnalysisIssues';

export interface PanelPrompt {
  stage: 'window' | 'meta';
  text: string;
}

interface ExternalAnswerPanelProps {
  channel: ImportChannel;
  status: ImportStatus;
  error: string | null;
  /** Нейтральная заметка: остановка разбора — не ошибка. */
  note: string | null;
  /** Просматриваемый набор (может быть уже разобранным). */
  window: ImportWindow | null;
  result: ImportWindowResult | null;
  /** Набор, который реально ждём: только у него есть приём ответа. */
  pendingIndex: number | null;
  prompt: PanelPrompt | null;
  answer: string;
  /** Панель показывает системный набор «Паспорт книги». */
  metaFocus: boolean;
  /** Все наборы глав разобраны: паспорт можно принимать. */
  metaReady: boolean;
  /** Метаданные уже получены. */
  metaDone: boolean;
  /** Подпись «почему рано» с числами; `null` — наборы закрыты. */
  metaBlockedLabel: string | null;
  /** Решения по замечаниям разобранного набора. */
  issueDecisions: Record<string, ImportIssueDecision>;
  onDecideIssue: (issue: ImportIssue, decision: ImportIssueDecision) => void;
  onAnswerChange: (value: string) => void;
  onAccept: (raw: string) => void;
  onRetry: () => void;
  onSkip: () => void;
  onCancel: () => void;
  /** Канал без ИИ: замечания честно пусты. */
  heuristic: boolean;
}

/** Оценка объёма в токенах для подписи промпта: 4 знака ≈ 1 токен. */
function approxTokens(text: string): number {
  return Math.round(text.length / 4);
}

export const ExternalAnswerPanel: React.FC<ExternalAnswerPanelProps> = ({
  channel,
  status,
  error,
  note,
  window,
  result,
  pendingIndex,
  prompt,
  answer,
  metaFocus,
  metaReady,
  metaDone,
  metaBlockedLabel,
  issueDecisions,
  onDecideIssue,
  onAnswerChange,
  onAccept,
  onRetry,
  onSkip,
  onCancel,
  heuristic,
}) => {
  const running = status === 'running';
  const isMeta = metaFocus;
  const isPending = !isMeta && window !== null && window.index === pendingIndex;
  // Поле ответа есть только у внешнего чата и только у паспорта книги, когда
  // наборы глав уже разобраны: раньше метаданные были скрытым финальным шагом.
  const metaAnswerable = isMeta && metaReady && channel === 'external';
  const canAnswer = channel === 'external' && (isPending || metaAnswerable);
  const issues = result?.issues ?? [];
  const missing = result?.missingChapters ?? [];

  const headerTitle = isMeta
    ? META_WINDOW_PANEL_TITLE
    : window
      ? windowLabel(window)
      : 'Наборы не спланированы';

  const submit = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    onAccept(text);
  };

  return (
    <div className="min-w-0 space-y-3" data-testid="book-import-answer-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
        <span
          className="min-w-0 truncate text-2xs font-semibold text-zinc-700 dark:text-zinc-200"
          data-testid="book-import-panel-title"
        >
          {headerTitle}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-2xs text-muted-foreground">
          {window && <span className="font-mono">{window.chars.toLocaleString('ru-RU')} зн.</span>}
          {result && (
            <span className={result.skipped ? 'text-muted-foreground' : 'text-success'}>
              {result.skipped ? 'пропущено' : 'готово'}
            </span>
          )}
          {!result && isPending && <span>{running ? 'в работе' : 'ждёт ответ'}</span>}
          {isMeta && (
            <span className={metaDone ? 'text-success' : undefined}>
              {metaDone ? 'готово' : metaReady ? (running ? 'в работе' : 'ждёт ответ') : 'ждёт разбора глав'}
            </span>
          )}
        </span>
      </div>

      {/* Паспорт книги открыт раньше времени: честно называем, чего не хватает. */}
      {isMeta && !metaReady && metaBlockedLabel && (
        <p
          data-testid="book-import-meta-blocked"
          className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-2xs text-muted-foreground"
        >
          {metaBlockedLabel}
        </p>
      )}

      {note && (
        <p className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-2xs text-muted-foreground" role="status">
          {note}
        </p>
      )}

      {error && (
        <div
          role="alert"
          data-testid="book-import-analysis-error"
          className="flex items-start gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-2xs text-destructive"
        >
          <ERROR className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {prompt && (
        <div className="rounded-2xl border border-zinc-200 bg-white/70 p-2 dark:border-zinc-800 dark:bg-zinc-900/40">
          <ChatPromptBlock
            prompt={prompt.text}
            label={isMeta ? 'Промпт метаданных' : window ? windowPromptLabel(window) : 'Промпт набора'}
            tokens={approxTokens(prompt.text)}
            testId="book-import-external-prompt-block"
            promptTestId="book-import-external-prompt"
            copyTestId="book-import-external-copy"
          />
        </div>
      )}

      {canAnswer && (
        <textarea
          value={answer}
          onChange={event => onAnswerChange(event.target.value)}
          onPaste={event => {
            const text = event.clipboardData.getData('text');
            if (!text.trim()) return;
            // Ответ приходит готовым: разбираем сразу, не заставляя нажимать.
            event.preventDefault();
            onAnswerChange(text);
            submit(text);
          }}
          placeholder={
            isMeta
              ? 'Вставьте ответ с метаданными — он разберётся сразу'
              : 'Вставьте ответ — разбор начнётся сразу'
          }
          data-testid="book-import-external-response"
          // Поле стоит у кромки прокручиваемой панели: внешний ring срезался
          // `overflow`, поэтому фокус рисуется по внутреннему контуру.
          className={cn(
            'min-h-[200px] w-full resize-y rounded-2xl border border-zinc-200 bg-white p-3 font-mono text-2xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200',
            focusRingInsetClass
          )}
        />
      )}

      {/* Действия набора — только когда есть что запускать или принимать.
          «Паспорт книги» до разбора глав показывает лишь объяснение выше. */}
      {(isPending || metaAnswerable) && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {canAnswer && (
              <Button
                type="button"
                size="sm"
                disabled={answer.trim().length === 0}
                onClick={() => submit(answer)}
                data-testid="book-import-external-submit"
                className="h-7 rounded-lg text-2xs"
              >
                Принять ответ
              </Button>
            )}
            {channel === 'api' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onRetry}
                data-testid="book-import-retry"
                className="h-7 gap-1 rounded-lg text-2xs"
              >
                <UNDO className="h-3 w-3" /> Повторить набор
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onSkip}
              data-testid="book-import-skip"
              className="h-7 rounded-lg text-2xs text-muted-foreground"
            >
              Пропустить набор
            </Button>
            {channel === 'api' && (running || status === 'paused' || status === 'error') && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onCancel}
                data-testid="book-import-cancel"
                className="h-7 gap-1 rounded-lg text-2xs text-muted-foreground"
              >
                <STOP className="h-3 w-3" /> Остановить
              </Button>
            )}
          </div>
          {channel === 'external' && (
            <p className="text-2xs text-muted-foreground">
              {isPending
                ? windowWaitingLabel(window!)
                : 'Все наборы разобраны, ждём паспорт книги.'}
            </p>
          )}
        </div>
      )}

      {!isPending && !isMeta && window && (
        <div className="space-y-2">
          {result && !result.skipped && (
            <div className="rounded-2xl border border-zinc-200 bg-white/70 px-3 py-2 text-2xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-200">
              <p className="font-semibold">
                Принято: {chaptersRangeLabel(result.chapterNumbers)}
              </p>
              <p className="text-muted-foreground">
                саммари: {result.summaries.length} · сущностей в диффе:{' '}
                {result.diff.charactersToCreate.length +
                  result.diff.locationsToCreate.length +
                  result.diff.itemsToCreate.length +
                  result.diff.plotLinesToCreate.length}
              </p>
            </div>
          )}
          {result?.skipped && (
            <p className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-2xs text-muted-foreground">
              Набор пропущен: сделанное не обнулено, пропуск виден в провенансе импорта.
            </p>
          )}
          {missing.length > 0 && (
            <div
              data-testid="book-import-missing-chapters"
              className="flex items-start gap-1.5 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-2xs text-warning"
            >
              <WARNING className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                В ответе не было глав: {missing.join(', ')}. Набор принят — если это ошибка,
                разберите его заново.
              </span>
              <CopyButton
                text={missing.join(', ')}
                label="Номера глав"
                testId="book-import-missing-copy"
                variant="ghost"
                className="h-7 text-2xs"
              />
            </div>
          )}
          <AnalysisIssues
            issues={issues}
            heuristic={heuristic}
            decisions={issueDecisions}
            onDecide={onDecideIssue}
          />
        </div>
      )}
    </div>
  );
};
