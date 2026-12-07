import React from 'react';
import { Checkbox } from '../ui/checkbox';
import { ScopeTag } from './generation/ScopeTag';

interface Props {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/**
 * Флажок «Пропускать ревизию, если замечаний нет» в мастере запуска.
 *
 * Единственный вход в решение «ревизия не нужна»: без галочки прогон правит
 * текст всегда, а оценка Критика сама по себе ничего не пропускает
 * (`hooks/continuousRevisionSkip.ts`). Область действия — устройство: это
 * привычка автора о расходе токенов, а не свойство книги. Выключено по умолчанию.
 */
export const GenerationSkipRevisionOption: React.FC<Props> = ({ checked, onCheckedChange }) => (
  <label
    data-testid="generation-skip-revision"
    className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 p-3 dark:border-zinc-800"
  >
    <Checkbox
      checked={checked}
      onCheckedChange={v => onCheckedChange(v === true)}
      className="mt-0.5"
    />
    <span className="min-w-0 flex-1 space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
      <span className="flex items-center gap-1.5">
        <span>Пропускать ревизию, если замечаний нет</span>
        <ScopeTag scope="device" />
      </span>
      <span className="block text-2xs leading-snug text-muted-foreground">
        Ревизия не выполняется, когда в паспорте правок нет замечаний и средняя оценка Критика не
        ниже 8. В мониторе появится строка «Ревизия пропущена». Без этой галочки ревизия
        выполняется всегда.
      </span>
    </span>
  </label>
);
