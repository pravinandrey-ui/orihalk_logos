import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SEGMENT_ACTIVE_CLASS, selectableCardClass } from '../../ui/selection';

export interface WizardSegmentOption<T extends string> {
  id: T;
  /** Короткая подпись сегмента: он делит ширину плитки. */
  label: string;
  icon?: LucideIcon;
  /** Подсказка сегмента — в `title`, чтобы не растягивать ряд. */
  title?: string;
}

/**
 * 1–3 равных сегмента в ряд — один контрол на все короткие решения мастера.
 *
 * Раньше «Тип произведения» был `SegmentedControl`, «Режим работы» — списком из
 * трёх вертикальных карточек, «Тон» и «Канал» — своими кнопками. Четыре
 * реализации одного выбора давали четыре разные высоты и четыре разных вида
 * активного состояния. Здесь одна: равные сегменты, общая подсказка под рядом.
 *
 * `testIdPrefix` сохраняет прежние `data-testid` (`wizard-mode-ai` и т.п.), на
 * которых держатся e2e-сценарии.
 *
 * Ряд **переносится**, а не усекается: подпись сегмента — это решение («Бесплатный»,
 * «Взрослая»), и обрезка «…» скрывала само слово. У сегмента есть минимальная
 * ширина, поэтому на узкой плитке четыре варианта встают 2×2, а на широкой — в
 * одну строку.
 */
export function WizardOptionSegments<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  testIdPrefix,
  testId,
  hint,
}: {
  value: T | null;
  onChange: (value: T) => void;
  options: ReadonlyArray<WizardSegmentOption<T>>;
  ariaLabel: string;
  testIdPrefix?: string;
  testId?: string;
  /** Общая подсказка под рядом: одна строка, высота плиток строки совпадает. */
  hint?: ReactNode;
}) {
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <div role="radiogroup" aria-label={ariaLabel} className="flex flex-wrap items-stretch gap-1.5">
        {options.map(option => {
          const Icon = option.icon;
          const active = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              title={option.title}
              onClick={() => onChange(option.id)}
              data-testid={testIdPrefix ? `${testIdPrefix}-${option.id}` : undefined}
              className={cn(
                'flex min-h-9 min-w-[6.5rem] flex-1 basis-[6.5rem] items-center justify-center gap-1.5 rounded-xl border px-2 py-1 text-center text-2xs font-semibold leading-tight transition-colors',
                selectableCardClass(active),
                active && SEGMENT_ACTIVE_CLASS
              )}
            >
              {Icon && (
                <Icon
                  className={cn('h-3.5 w-3.5 shrink-0', active ? 'text-primary' : 'text-muted-foreground')}
                />
              )}
              <span className="min-w-0">{option.label}</span>
            </button>
          );
        })}
      </div>
      {hint && <p className="text-2xs leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}
