import type { FC } from 'react';
import { Checkbox } from '../../ui/checkbox';

/**
 * Строка выбора параметра запуска: чекбокс, подпись, пояснение и предупреждение.
 * Живёт отдельно от шага «Запуск», чтобы подпись и предупреждение были в одном
 * месте для всех переключателей шага.
 */
export const CheckboxRow: FC<{
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  warning?: string | null;
  /** Вариант недоступен в текущей конфигурации — причина в `hint`. */
  disabled?: boolean;
}> = ({ checked, onChange, label, hint, warning, disabled = false }) => (
  <>
    <Checkbox
      checked={checked}
      disabled={disabled}
      onCheckedChange={v => onChange(v === true)}
      // Явное имя: подпись лежит соседним `span`, и полагаться на неявную
      // связь `label` с кнопкой Radix нельзя.
      aria-label={label}
      className="mt-0.5"
    />
    <span
      className={
        disabled ? 'text-xs text-muted-foreground' : 'text-xs text-zinc-700 dark:text-zinc-300'
      }
    >
      {label}
      {hint && (
        <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
          {hint}
        </span>
      )}
      {warning && (
        <span className="mt-0.5 block text-2xs text-warning dark:text-warning">{warning}</span>
      )}
    </span>
  </>
);
