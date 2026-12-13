import React from 'react';
import { Checkbox } from '../ui/checkbox';
import { ScopeTag } from './generation/ScopeTag';

interface Props {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/**
 * Флажок «Спрашивать замечания перед ревизией».
 *
 * Прогон встаёт перед Мастером ревизии и показывает замечания Критика, Беты и
 * Непрерывности с чекбоксами: автор видит, что именно будет исправляться.
 * Без галочки замечания уходят в ревизию автоматически (прежнее поведение).
 *
 * Область действия — книга: решение запоминается в её `generationConfig`, а не
 * на один прогон. Вынесен из `ContinuousGeneration`, как и соседние флажки.
 */
export const GenerationCritiqueOption: React.FC<Props> = ({ checked, onCheckedChange }) => (
  <label
    data-testid="generation-pause-before-revision"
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
          Спрашивать замечания перед ревизией
        </span>
        <ScopeTag scope="book" />
      </span>
      <span className="block text-2xs leading-snug text-muted-foreground">
        прогон встанет и покажет замечания анализа с чекбоксами — лишнее можно снять
      </span>
    </span>
  </label>
);
