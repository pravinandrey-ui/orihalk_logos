import React from 'react';
import { FinaleMode, FINALE_MODE_HINTS, FINALE_MODE_LABELS } from '../../types/finale';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Checkbox } from '../ui/checkbox';
import { cn } from '@/lib/utils';
import { CheckCircle2, GitBranch, Layers } from 'lucide-react';

const MODE_ICONS: Record<FinaleMode, React.ReactNode> = {
  closed: <CheckCircle2 className="h-4 w-4" />,
  open: <GitBranch className="h-4 w-4" />,
  hybrid: <Layers className="h-4 w-4" />,
};

const MODE_ORDER: FinaleMode[] = ['closed', 'hybrid', 'open'];

interface FinaleModeStepProps {
  mode: FinaleMode;
  onModeChange: (mode: FinaleMode) => void;
  maxOpenThreads: number;
  onMaxOpenThreadsChange: (value: number) => void;
  autoFinalize: boolean;
  onAutoFinalizeChange: (value: boolean) => void;
  /** ИИ-финализатор доступен: есть ключ и не выбран внешний канал. */
  llmAvailable: boolean;
  channelExternal: boolean;
}

/** Шаг «Режим» диалога финализации: тип финала, допуск крючков, авто-контроль. */
export const FinaleModeStep: React.FC<FinaleModeStepProps> = ({
  mode,
  onModeChange,
  maxOpenThreads,
  onMaxOpenThreadsChange,
  autoFinalize,
  onAutoFinalizeChange,
  llmAvailable,
  channelExternal,
}) => (
  <div className="space-y-4">
    {!llmAvailable && (
      <div className="rounded-2xl border border-info/25 bg-info/10 p-3 text-2xs leading-snug text-info dark:border-info/30 dark:bg-info/15 dark:text-info">
        {channelExternal
          ? 'ИИ-часть выполняется во внешнем чате: промпт копируется вручную, API не вызывается. Детерминированная оценка линий доступна сразу.'
          : 'ИИ-финализатор недоступен без ключа API. Будет показана детерминированная оценка линий и полноты финала.'}
      </div>
    )}

    <div className="space-y-2">
      <Label className="text-xs font-semibold text-zinc-600 dark:text-muted-foreground">Тип финала</Label>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {MODE_ORDER.map(option => (
          <button
            key={option}
            type="button"
            onClick={() => onModeChange(option)}
            className={cn(
              'flex flex-col gap-1 rounded-2xl border p-3 text-left transition-colors',
              mode === option
                ? 'border-primary/25 bg-primary/10 dark:border-primary/30 dark:bg-primary/15'
                : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-800'
            )}
          >
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              <span className="text-primary">{MODE_ICONS[option]}</span>
              {FINALE_MODE_LABELS[option]}
            </span>
            <span className="text-2xs leading-snug text-muted-foreground">{FINALE_MODE_HINTS[option]}</span>
          </button>
        ))}
      </div>
    </div>

    {mode !== 'closed' && (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
        <div className="min-w-0">
          <Label htmlFor="finale-max-open" className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            Допустимо открытых линий
          </Label>
          <p className="mt-0.5 text-2xs text-muted-foreground">
            Сколько «крючков» на продолжение финал может оставить.
          </p>
        </div>
        <Input
          id="finale-max-open"
          type="number"
          min={0}
          max={20}
          value={maxOpenThreads}
          onChange={e => onMaxOpenThreadsChange(Math.max(0, Math.min(20, parseInt(e.target.value, 10) || 0)))}
          className="h-9 w-16 shrink-0 rounded-xl text-center text-xs tabular-nums"
        />
      </div>
    )}

    <label className="flex items-start gap-2.5 rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
      <Checkbox
        checked={autoFinalize}
        onCheckedChange={v => onAutoFinalizeChange(v === true)}
        className="mt-0.5"
      />
      <span className="text-xs text-zinc-700 dark:text-zinc-300">
        Авто-контроль в непрерывной генерации
        <span className="block text-2xs text-muted-foreground">
          Прогон остановится у пред-финальной главы и предложит финализацию.
        </span>
      </span>
    </label>

    <div className="rounded-2xl bg-zinc-50 p-3 text-2xs text-muted-foreground dark:bg-zinc-900">
      Финализатор посмотрит написанные главы и статусы сюжетных линий и предложит, какие линии
      закрыть и в каких главах. Один запрос к модели на запуск.
    </div>
  </div>
);
