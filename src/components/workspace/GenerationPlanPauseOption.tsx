import React from 'react';
import { Checkbox } from '../ui/checkbox';
import { ScopeTag } from './generation/ScopeTag';

interface Props {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/**
 * Флажок «Показывать план главы перед текстом».
 *
 * Выключен по умолчанию осознанно: прогон, который встаёт дважды на главу
 * (план + текст), перестаёт быть непрерывным. Включённый флажок даёт последнюю
 * точку, где правка стоит дёшево, — план до того, как текст написан.
 *
 * Область действия — книга: «я хочу видеть планы» — свойство этой книги, а не
 * привычка устройства и не обещание одного прогона.
 */
export const GenerationPlanPauseOption: React.FC<Props> = ({ checked, onCheckedChange }) => (
  <label
    data-testid="generation-pause-before-prose"
    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800"
  >
    <Checkbox
      checked={checked}
      onCheckedChange={v => onCheckedChange(v === true)}
      className="mt-0.5"
    />
    <span className="min-w-0 space-y-1">
      <span className="flex items-center gap-1.5">
        <span className="text-xs text-zinc-700 dark:text-zinc-300">
          Показывать план главы перед текстом
        </span>
        <ScopeTag scope="book" />
      </span>
      <span className="block text-2xs leading-snug text-muted-foreground">
        прогон встанет между планом и прозой: план можно поправить или пересобрать, и текст
        напишется уже по нему
      </span>
    </span>
  </label>
);
