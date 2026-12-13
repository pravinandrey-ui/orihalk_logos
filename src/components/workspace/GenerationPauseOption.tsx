import React from 'react';
import { Checkbox } from '../ui/checkbox';

interface Props {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/**
 * Флажок «Пауза перед каждой следующей главой» в мастере запуска.
 *
 * Стоит сразу под «Передавать все идеи в работу»: обе настройки отвечают на один
 * вопрос — как прогон идёт по главам. Вынесен из `ContinuousGeneration`, как и
 * флажок идей: диалог не растёт, а флажок читается отдельно.
 */
export const GenerationPauseOption: React.FC<Props> = ({ checked, onCheckedChange }) => (
  <label
    data-testid="generation-pause-between"
    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800"
  >
    <Checkbox
      checked={checked}
      onCheckedChange={v => onCheckedChange(v === true)}
      className="mt-0.5"
    />
    <span className="min-w-0 text-xs text-zinc-700 dark:text-zinc-300">
      Пауза перед каждой следующей главой
    </span>
  </label>
);
