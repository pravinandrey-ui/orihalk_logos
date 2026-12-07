import React from 'react';
import { Checkbox } from '../ui/checkbox';
import { ScopeTag } from './generation/ScopeTag';

interface Props {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/**
 * Флажок «Передавать все идеи в работу» в мастере запуска.
 *
 * Вынесен из `ContinuousGeneration`, чтобы диалог не рос: флажок локальный для
 * прогона (в `generationConfig` не пишется), потому что обещание — «в этой
 * генерации». Область действия подписана чипом, а не ещё одной строкой текста.
 */
export const GenerationIdeasOption: React.FC<Props> = ({ checked, onCheckedChange }) => (
  <label
    data-testid="generation-pass-all-ideas"
    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800"
  >
    <Checkbox
      checked={checked}
      onCheckedChange={v => onCheckedChange(v === true)}
      className="mt-0.5"
    />
    <span className="min-w-0 space-y-1">
      <span className="flex items-center gap-1.5">
        <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
          Передавать все идеи в работу
        </span>
        <ScopeTag scope="run" />
      </span>
      <span className="block text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
        не спрашивать в этом прогоне, какие идеи главы брать дальше
      </span>
    </span>
  </label>
);
