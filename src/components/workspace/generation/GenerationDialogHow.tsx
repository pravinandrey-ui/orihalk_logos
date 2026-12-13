import React from 'react';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { Label } from '../../ui/label';
import { cn } from '@/lib/utils';
import { GenerationPauseOption } from '../GenerationPauseOption';
import { CHANNEL_OPTIONS } from '../generationChannelOptions';
import type { GenerationChannel } from '../../../types/book';
import { formatTokenThreshold } from '../../../utils/runTokens';
import { formatExactTokens } from '../../../utils/tokenFormat';

export interface GenerationDialogHowProps {
  channel: GenerationChannel;
  onChannelChange: (channel: GenerationChannel) => void;
  pauseBetweenChapters: boolean;
  onPauseBetweenChaptersChange: (value: boolean) => void;
  /**
   * Жёсткий лимит прогона в токенах; `null` — без лимита. Поле принимает
   * тысячи токенов: «500» — это 500 000, так удобнее набирать.
   */
  stopTokens: number | null;
  onStopTokensChange: (tokens: number | null) => void;
  /** Мягкий порог напоминания — подсказкой рядом с лимитом. */
  warnTokens: number;
  /** Указание на этот прогон: сессионное влияние, в книгу не пишется. */
  directive: string;
  onDirectiveChange: (value: string) => void;
}

/**
 * Зона «Как идти»: канал, пауза между главами, лимит токенов и указание на
 * прогон.
 *
 * Внешний канал означает «токены API не тратятся» — и лимит, и оценка в этом
 * случае молчат: останавливать нечего. Указание на прогон — не настройка книги
 * и не пункт книги: оно действует до конца прогона и уезжает в промпт блоком
 * `[УКАЗАНИЕ НА ПРОГОН]`.
 */
export const GenerationDialogHow: React.FC<GenerationDialogHowProps> = ({
  channel,
  onChannelChange,
  pauseBetweenChapters,
  onPauseBetweenChaptersChange,
  stopTokens,
  onStopTokensChange,
  warnTokens,
  directive,
  onDirectiveChange,
}) => (
  <section className="space-y-3" aria-labelledby="generation-how-title">
    <h3
      id="generation-how-title"
      className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
    >
      Как идти
    </h3>

    <div className="space-y-1.5">
      <Label className="text-2xs text-muted-foreground">
        Канал на этот прогон{' '}
        <span className="font-normal normal-case">— режимы этапов не меняются</span>
      </Label>
      <div className="grid grid-cols-3 gap-2">
        {CHANNEL_OPTIONS.map(option => {
          const Icon = option.icon;
          const active = channel === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => onChannelChange(option.id)}
              aria-pressed={active}
              className={cn(
                'flex flex-col gap-0.5 rounded-xl border p-2.5 text-left transition-colors',
                active
                  ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                  : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700'
              )}
            >
              <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                <Icon
                  className={cn('h-3.5 w-3.5', active ? 'text-primary' : 'text-muted-foreground')}
                />
                {option.label}
              </span>
              <span className="text-2xs leading-snug text-muted-foreground">{option.hint}</span>
            </button>
          );
        })}
      </div>
      {channel === 'external' && (
        <p className="text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
          Этапы откроются в диалоге внешнего чата; прогон продолжится после «Применить и
          продолжить». Токены API не тратятся — останавливать по лимиту нечего.
        </p>
      )}
    </div>

    <GenerationPauseOption
      checked={pauseBetweenChapters}
      onCheckedChange={onPauseBetweenChaptersChange}
    />

    <p className="text-2xs leading-snug text-muted-foreground">
      Прогресс и журнал прогона живут до перезагрузки страницы; текст глав, версии и расход API
      сохраняются. Закрытие окна прогон не останавливает, «Стоп» — останавливает.
    </p>

    {channel !== 'external' && (
      <div className="space-y-1.5 rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800">
        <Label htmlFor="generation-stop-tokens" className="text-2xs text-muted-foreground">
          Остановиться после, тыс. токенов
        </Label>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Input
            id="generation-stop-tokens"
            type="number"
            min={1}
            inputMode="numeric"
            placeholder="без лимита"
            value={stopTokens === null ? '' : String(Math.round(stopTokens / 1000))}
            onChange={e => {
              const parsed = parseInt(e.target.value, 10);
              onStopTokensChange(Number.isFinite(parsed) && parsed > 0 ? parsed * 1000 : null);
            }}
            className="w-28 rounded-lg text-xs tabular-nums"
          />
          <p className="min-w-0 flex-1 text-2xs leading-snug text-muted-foreground">
            {stopTokens === null
              ? 'Пусто — без лимита: прогон не остановится сам, порог напоминания мягкий.'
              : `Лимит ${formatExactTokens(stopTokens)} токенов: сторож проверит его между вызовами — текущий запрос успеет завершиться.`}
            {' '}Мягкий порог напоминания: {formatTokenThreshold(warnTokens)}.
          </p>
        </div>
      </div>
    )}

    {/* Указание на прогон: сессионное влияние, а не свойство книги. */}
    <div className="space-y-1.5">
      <Label htmlFor="generation-run-directive" className="text-2xs text-muted-foreground">
        Указание на этот прогон
      </Label>
      {/* Указание уезжает в промпт целым блоком: это свободный текст на несколько
          предложений, а не короткая подпись. Enter остаётся переносом строки. */}
      <Textarea
        id="generation-run-directive"
        data-testid="generation-run-directive"
        rows={2}
        value={directive}
        onChange={e => onDirectiveChange(e.target.value)}
        placeholder="например: больше действия, меньше описаний природы"
        className="resize-y rounded-lg text-xs"
      />
      <p className="text-2xs leading-snug text-muted-foreground">
        Enter — новая строка. Действует до конца прогона, в книгу не записывается: уезжает в промпт
        блоком «Указание на прогон».
      </p>
    </div>
  </section>
);
