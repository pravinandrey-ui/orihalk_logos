import React from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { Minus, Plus, RotateCcw } from 'lucide-react';

/**
 * Компактный контрол лимита токенов: ввод числа + ступени ±1024.
 *
 * Пустое значение = «без лимита»: параметр max_tokens не отправляется вовсе
 * (Anthropic дополнительно упирается в свой модель-максимум). Вынесено из
 * `AgentManager.tsx` — используется дважды (форма нового агента и редактор), а
 * файл держится в бюджете.
 */

/** База для ступеней ±1024, когда лимит не задан («без лимита»). */
const MAX_TOKENS_STEP_BASE = 8192;

export const MaxTokensControl: React.FC<{
  value?: number;
  onChange: (value: number | undefined) => void;
}> = ({ value, onChange }) => {
  const base = value ?? MAX_TOKENS_STEP_BASE;
  const clamp = (n: number) => Math.max(256, Math.round(n));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs font-medium">
        <span className="text-zinc-700 dark:text-zinc-300">Макс. токенов:</span>
        {value ? (
          <span className="font-mono font-bold text-primary">{value}</span>
        ) : (
          // BUG-3: вместо обрезанного «без лим» — символ ∞ с подсказкой.
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="cursor-help font-mono text-base font-bold leading-none text-success"
                aria-label="без лимита"
              >
                ∞
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-xs">
              без лимита
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="icon"
          onClick={() => onChange(clamp(base - 1024))}
          className="h-8 w-8 shrink-0 rounded-lg"
          aria-label="Уменьшить лимит токенов"
        >
          <Minus className="h-3.5 w-3.5" />
        </Button>
        <Input
          type="number"
          min={256}
          step={256}
          value={value ?? ''}
          placeholder="∞"
          onChange={e => {
            const n = parseInt(e.target.value, 10);
            onChange(Number.isFinite(n) && n > 0 ? clamp(n) : undefined);
          }}
          className="h-8 rounded-lg text-xs"
        />
        <Button
          variant="outline"
          size="icon"
          onClick={() => onChange(clamp(base + 1024))}
          className="h-8 w-8 shrink-0 rounded-lg"
          aria-label="Увеличить лимит токенов"
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                variant="outline"
                size="icon"
                onClick={() => onChange(undefined)}
                disabled={value == null}
                className="h-8 w-8 shrink-0 rounded-lg"
                aria-label="Сбросить лимит токенов (без лимита)"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            Сбросить к стандартному
          </TooltipContent>
        </Tooltip>
      </div>
      <p className="text-2xs leading-snug text-muted-foreground">
        Пустое значение (∞) — без лимита: ответ не обрезается, но растут число токенов и время
        ожидания.
      </p>
    </div>
  );
};
