// icon-allow-file: WRITING — значок карточки «Лёгкий» и тип реестра иконок, осознанный повтор
import React from 'react';
import { cn } from '@/lib/utils';
import {
  INTERFACE_COMPLEXITIES,
  type InterfaceComplexity,
} from '../../utils/interfaceMode';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { CONFIRM, DETAILS, SETTINGS, STRUCTURE, WRITING } from '../icons/semantics';
import { settingsAnchor } from '../../data/settingsRegistry';

const COMPLEXITY_ICONS: Record<InterfaceComplexity, typeof WRITING> = {
  light: WRITING,
  standard: STRUCTURE,
  extended: DETAILS,
};

/**
 * «Сложность интерфейса» — одна настройка, которая прячет всё лишнее:
 * в «Лёгком» остаётся только авторское, в «Стандартном» ИИ-разделы
 * появляются лишь при подключённом ИИ, в «Расширенном» видны технические
 * разделы и экспертные настройки.
 */
export const InterfaceComplexityCard: React.FC = () => {
  const { complexity, setComplexity } = useInterfaceMode();

  return (
    <section
      id={settingsAnchor('complexity')}
      data-testid="settings-complexity"
      className="rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <SETTINGS className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-foreground">Режим отображения</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Что показывать в приложении: Лёгкий, Стандартный или Расширенный. Меняются
            только видимые разделы и настройки — книги, текст и оформление остаются на месте.
          </p>
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label="Режим отображения"
        className="mt-4 grid gap-2 sm:grid-cols-3"
      >
        {INTERFACE_COMPLEXITIES.map(option => {
          const active = complexity === option.id;
          const Icon = COMPLEXITY_ICONS[option.id];
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`interface-complexity-${option.id}`}
              onClick={() => setComplexity(option.id)}
              className={cn(
                'rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                active
                  ? 'border-primary/50 bg-primary/10 shadow-sm'
                  : 'border-border bg-background hover:border-primary/30 hover:bg-muted/40'
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Icon className="h-3.5 w-3.5 text-primary" />
                  {option.label}
                </span>
                {active && <CONFIRM className="h-3.5 w-3.5 shrink-0 text-primary" />}
              </span>
              <span className="mt-1 block text-2xs leading-relaxed text-muted-foreground">
                {option.hint}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
