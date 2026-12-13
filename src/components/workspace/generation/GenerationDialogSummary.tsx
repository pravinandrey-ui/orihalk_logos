import React from 'react';
import { cn } from '@/lib/utils';
import { approximateTokens, formatExactTokens, sourceLabel } from '../../../utils/tokenFormat';
import { countLabel } from '../../../utils/pluralize';
import type { RunEstimate } from '../../../utils/runEstimate';
import type { GenerationChannel } from '../../../types/book';
import { CHANNEL_OPTIONS } from '../generationChannelOptions';

export interface GenerationDialogSummaryProps {
  startNumber: number;
  chaptersToGenerate: number;
  /** Сколько глав с текстом получат новый план (их текст останется). */
  replanned: number;
  /** Оценка объёма; `null` — считать нечего (нет этапов). */
  estimate: RunEstimate | null;
  channel: GenerationChannel;
  /** Нет ключа для выбранного провайдера (и канал не внешний). */
  missingKey: boolean;
}

/**
 * Итоговая строка мастера: «Главы 3–7 · 5 глав · ≈ 1.1 млн входных + ≈ 220 тыс.
 * ответных · канал: API».
 *
 * Одна строка вместо трёх блоков: автор видит, что именно запустит, до нажатия
 * «Запустить». Токены подписаны «≈»; в оценку входят этапы и служебный паспорт,
 * но не повторы и фолбэк — поэтому это не «точная стоимость». При внешнем канале
 * чисел API нет: этапы идут в чат, токены API не тратятся.
 */
export const GenerationDialogSummary: React.FC<GenerationDialogSummaryProps> = ({
  startNumber,
  chaptersToGenerate,
  replanned,
  estimate,
  channel,
  missingKey,
}) => {
  const endNumber = startNumber + chaptersToGenerate - 1;
  const channelLabel = CHANNEL_OPTIONS.find(option => option.id === channel)?.label ?? 'API';
  const external = channel === 'external';
  const showTokens = !external && estimate !== null && estimate.totalTokens > 0;
  const showService = showTokens && estimate !== null && estimate.serviceTokens > 0;

  return (
    <div
      data-testid="generation-summary"
      className="space-y-1 rounded-xl border border-primary/20 bg-primary/5 p-2.5 text-2xs leading-snug text-zinc-700 dark:border-primary/25 dark:bg-primary/10 dark:text-zinc-200"
    >
      <p className="font-semibold tabular-nums">
        Главы {startNumber}–{endNumber} · {countLabel(chaptersToGenerate, ['глава', 'главы', 'глав'])}
        {showTokens && estimate && (
          <>
            {' · '}
            <span
              title={`≈ ${formatExactTokens(estimate.inputTokens)} ${sourceLabel('input')} · ≈ ${formatExactTokens(estimate.outputTokens)} ${sourceLabel('output')}`}
            >
              {approximateTokens(estimate.inputTokens)} входных +{' '}
              {approximateTokens(estimate.outputTokens)} ответных
              {showService ? ` + ${approximateTokens(estimate.serviceTokens)} служебных` : ''}
            </span>
          </>
        )}
        {' · '}канал: {channelLabel}
        {replanned > 0 && (
          <span className="ml-1 font-normal text-warning">
            · у {countLabel(replanned, ['главы', 'глав', 'глав'])} с текстом пересоберётся план
          </span>
        )}
      </p>
      <p className={cn('text-2xs text-muted-foreground')}>
        {external
          ? 'этапы идут в чат: токены API не тратятся'
          : showTokens
            ? `оценка этапов и паспорта · ≈ ${estimate?.calls ?? 0} вызовов · повторы и фолбэк не входят · время зависит от провайдера`
            : 'оценка появится, когда выбраны платные этапы'}
      </p>
      {missingKey && !external && (
        <p className="font-medium text-warning">
          Для выбранного провайдера не задан ключ — откройте «Ключи API» перед запуском.
        </p>
      )}
    </div>
  );
};
