import React from 'react';
import { ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import {
  COUNTER_FORMATS,
  COUNTER_FORMAT_LABELS,
  CounterFormat,
  Volume,
  formatVolume,
} from '../../utils/volumeCounters';
import { cn } from '@/lib/utils';

interface CounterPickerProps {
  /** Объём, который надо показать в выбранной пользователем комбинации. */
  volume: Volume;
  /** `sm` — компактный вариант для тесных футеров (дерево, карточки). */
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Кнопка-счётчик объёма и меню выбора счётчиков.
 *
 * Настройка живёт в `useVolumePrefsStore` — одно хранилище на футер редактора,
 * дерево глав, аналитику и «Настройки → Интерфейс». Основной счётчик — авторские
 * листы; любой можно скрыть, но последний оставшийся не отключается.
 */
export const CounterPicker: React.FC<CounterPickerProps> = ({
  volume,
  size = 'md',
  className,
}) => {
  const formats = useVolumePrefsStore(state => state.formats);
  const toggleFormat = useVolumePrefsStore(state => state.toggleFormat);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="counter-picker"
          title="Счётчики объёма"
          aria-label={`Объём: ${formatVolume(volume, formats)}`}
          className={cn(
            'inline-flex items-center gap-1 rounded-full border border-transparent px-2 py-0.5 text-2xs tabular-nums text-muted-foreground transition-colors',
            'hover:border-zinc-200 hover:bg-zinc-50 hover:text-zinc-700 dark:hover:border-zinc-800 dark:hover:bg-zinc-900 dark:hover:text-zinc-200',
            'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40',
            size === 'sm' && 'px-1.5',
            className
          )}
        >
          <span className="truncate">{formatVolume(volume, formats)}</span>
          <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 rounded-xl p-1">
        <DropdownMenuLabel className="px-2 py-1.5 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          Счётчики объёма
        </DropdownMenuLabel>
        {COUNTER_FORMATS.map(format => {
          const checked = formats.includes(format);
          return (
            <DropdownMenuCheckboxItem
              key={format}
              checked={checked}
              disabled={checked && formats.length === 1}
              onSelect={event => event.preventDefault()}
              onCheckedChange={() => toggleFormat(format as CounterFormat)}
              className="gap-2 rounded-lg text-xs"
            >
              <span className="flex-1">{COUNTER_FORMAT_LABELS[format]}</span>
              {format === 'authorSheets' && (
                <span className="text-2xs text-muted-foreground">основной</span>
              )}
            </DropdownMenuCheckboxItem>
          );
        })}
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-2xs leading-relaxed text-muted-foreground">
          Порядок: авторские листы → знаки → слова. Настройка общая для приложения.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
