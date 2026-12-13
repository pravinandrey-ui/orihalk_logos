import React, { Fragment } from 'react';
import { cn } from '@/lib/utils';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';

/** Описание шага мастера для степпера (данные, а не хардкод). */
export interface WizardStepDefinition {
  id: string;
  title: string;
  icon: LucideIcon;
}

interface WizardStepperProps {
  /** Все шаги мастера по порядку. */
  steps: readonly WizardStepDefinition[];
  /** Индекс текущего шага. */
  currentIndex: number;
  /** Переход к шагу по индексу (вызывается только для пройденных шагов). */
  onSelectStep: (index: number) => void;
  /** Блокировка навигации (например, во время создания произведения). */
  disabled?: boolean;
}

/**
 * Соседний шаг. «◀» — действие («вернуться на пройденный шаг»), «▶» —
 * информация: вперёд мастер пускает только кнопкой «Далее», потому что шаг
 * может быть не заполнен. Две разные роли — два разных поведения, а не две
 * одинаково погашенные стрелки.
 */
const Neighbor: React.FC<{
  step?: WizardStepDefinition;
  index?: number;
  side: 'prev' | 'next';
  onSelect?: (index: number) => void;
  disabled?: boolean;
}> = ({ step, index, side, onSelect, disabled }) => {
  const EmptyIcon = side === 'prev' ? ChevronLeft : ChevronRight;
  const clickable = side === 'prev' && Boolean(step) && index != null && Boolean(onSelect) && !disabled;
  const tooltipId = React.useId();
  const name = step
    ? `${side === 'prev' ? 'Предыдущий' : 'Следующий'} шаг: ${step.title}`
    : side === 'prev'
      ? 'Предыдущего шага нет'
      : 'Следующего шага нет';
  const hint = step
    ? `${side === 'prev' ? 'Назад' : 'Дальше'}: ${step.title}${
        index != null ? ` (шаг ${index + 1})` : ''
      }`
    : side === 'prev'
      ? 'Это первый шаг мастера'
      : 'Это последний шаг мастера';
  // «▶» не действие: вперёд пускает только кнопка «Далее», потому что шаг может
  // быть не заполнен. Disabled-кнопка с aria-label действия сначала обещала
  // переход, а потом молча игнорировала клавиатуру и скринридер. Информационный
  // значок — фокусируемый span с ролью img: его имя говорит, что это следующий
  // шаг, а aria-describedby связывает с тултипом.
  const ariaLabel =
    !clickable && side === 'next' && step
      ? `${name}. Вперёд мастер пускает кнопкой «Далее»`
      : name;
  const appearance = cn(
    'flex h-8 w-8 items-center justify-center rounded-xl border transition-colors',
    clickable
      ? 'border-border bg-card text-zinc-600 hover:bg-muted hover:text-primary dark:text-zinc-300 dark:hover:bg-zinc-800'
      : 'cursor-default border-border bg-card text-muted-foreground dark:text-muted-foreground',
    !step && 'border-dashed border-border text-zinc-300 dark:text-zinc-700'
  );
  const icon = step ? <step.icon className="h-4 w-4" /> : <EmptyIcon className="h-4 w-4" />;

  if (!clickable) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role="img"
            tabIndex={0}
            aria-label={ariaLabel}
            aria-describedby={tooltipId}
            data-testid={`wizard-neighbor-${side}`}
            className={appearance}
          >
            {icon}
          </span>
        </TooltipTrigger>
        <TooltipContent id={tooltipId} side="bottom" className="text-xs">
          {hint}
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => onSelect?.(index as number)}
          aria-label={ariaLabel}
          aria-describedby={tooltipId}
          data-testid={`wizard-neighbor-${side}`}
          className={appearance}
        >
          {icon}
        </button>
      </TooltipTrigger>
      <TooltipContent id={tooltipId} side="bottom" className="text-xs">
        {hint}
      </TooltipContent>
    </Tooltip>
  );
};

/**
 * Однорядный адаптивный индикатор шагов мастера настройки книги — в стиле
 * `PipelineStepper`.
 *
 * ```
 * [◀] [ иконка  Текущий шаг  N/M  ▼ ] [▶]
 * ```
 *
 *  - `◀` возвращает на пройденный шаг (кнопка), `▶` — информационный значок:
 *    фокусируемый span с тултипом (название + номер), вперёд ведёт только
 *    «Далее». Без соседа значок тоже остаётся доступен, но не кликается.
 *    Оба скрыты уже `768px`.
 *  - центральная карточка — текущий шаг: иконка, название, счётчик `N/M` и `▼`;
 *    клик раскрывает список всех шагов (без второго ряда кнопок).
 *  - список сгруппирован «Текущий / Ожидают / Пройдено»: к любому пройденному
 *    шагу можно вернуться, будущие — неактивны.
 *
 * Вся ширина адаптивная, а не по порогам: карточка сжимается и обрезает название
 * (`min-w-0` / `truncate`), фиксированные элементы не сжимаются (`shrink-0`),
 * поэтому степпер остаётся в одну строку и не переносит «Запуск» на второй ряд.
 */
export const WizardStepper: React.FC<WizardStepperProps> = ({
  steps,
  currentIndex,
  onSelectStep,
  disabled,
}) => {
  const total = steps.length;
  if (total === 0) return null;

  const index = Math.min(Math.max(currentIndex, 0), total - 1);
  const current = steps[index];
  if (!current) return null;

  const prev = index > 0 ? steps[index - 1] : undefined;
  const next = index < total - 1 ? steps[index + 1] : undefined;
  const CurrentIcon = current.icon;

  const groups: Array<{ key: string; title: string; items: number[] }> = [
    { key: 'current', title: 'Текущий', items: [] },
    { key: 'pending', title: 'Ожидают', items: [] },
    { key: 'done', title: 'Пройдено', items: [] },
  ];
  for (let i = 0; i < steps.length; i += 1) {
    if (i === index) groups[0].items.push(i);
    else if (i < index) groups[2].items.push(i);
    else groups[1].items.push(i);
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {/* «◀» возвращает на пройденный шаг, «▶» только сообщает, что будет дальше */}
      <div className="hidden shrink-0 items-center md:flex">
        <Neighbor
          step={prev}
          index={prev ? index - 1 : undefined}
          side="prev"
          onSelect={onSelectStep}
          disabled={disabled}
        />
      </div>

      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={disabled}
                aria-current="step"
                aria-label={`Шаг ${index + 1} из ${total}: ${current.title}. Открыть список шагов`}
                className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-xl bg-primary px-2.5 text-primary-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CurrentIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 truncate text-xs font-semibold">{current.title}</span>
                <span className="ml-auto shrink-0 rounded-lg bg-white/20 px-1.5 py-px text-2xs font-semibold tabular-nums">
                  {index + 1}/{total}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-[260px] text-xs leading-relaxed">
            <span className="font-semibold">
              Шаг {index + 1} из {total}: {current.title}
            </span>
            <span className="block text-xs opacity-80">
              Нажмите, чтобы перейти к другому шагу
            </span>
          </TooltipContent>
        </Tooltip>

        <DropdownMenuContent align="start" className="w-72 rounded-2xl p-1.5">
          {groups.map((group, groupIndex) => {
            if (group.items.length === 0) return null;
            return (
              <Fragment key={group.key}>
                {groupIndex > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel className="px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {group.title}
                </DropdownMenuLabel>
                {group.items.map(i => {
                  const step = steps[i];
                  const isCurrent = i === index;
                  const isDone = i < index;
                  const reachable = i <= index;
                  return (
                    <DropdownMenuItem
                      key={step.id}
                      disabled={!reachable}
                      onSelect={() => reachable && onSelectStep(i)}
                      className={cn(
                        'items-center gap-2 rounded-xl px-2.5 py-2',
                        reachable ? 'cursor-pointer' : 'cursor-default'
                      )}
                    >
                      <step.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-800 dark:text-zinc-100">
                        {step.title}
                      </span>
                      {/* Статусы шага — те же три тона, что у пиллов пайплайна. */}
                      {isCurrent ? (
                        <span className="shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-2xs font-semibold text-primary-foreground">
                          текущий
                        </span>
                      ) : isDone ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-success/10 px-1.5 py-0.5 text-2xs font-semibold text-success">
                          <Check className="h-3 w-3" /> пройден
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground dark:bg-zinc-800">
                          шаг {i + 1}
                        </span>
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </Fragment>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="hidden shrink-0 items-center md:flex">
        <Neighbor step={next} index={next ? index + 1 : undefined} side="next" />
      </div>
    </div>
  );
};
