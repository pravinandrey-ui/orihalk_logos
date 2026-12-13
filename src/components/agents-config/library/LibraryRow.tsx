import React from 'react';
import { cn } from '@/lib/utils';
import { Checkbox } from '../../ui/checkbox';
import { catalogRowClass, focusRingClass } from '../../ui/selection';

/**
 * Шелл строки Библиотеки: выбор → имя и бейджи → подсказка.
 *
 * Строка несёт **только опознание записи**. Действия (обогатить, изменить,
 * сбросить, скрыть, удалить) ушли в панель описания (`LibraryDetailActions`):
 * строка — это «что здесь есть», панель — «что с этим можно сделать». Так на
 * телефоне действие остаётся доступным тапом по строке (панель раскрывается под
 * ней), а в широком режиме — без наведения на иконку шириной 28px.
 *
 * `testId` — старый контракт (`library-genre-Детектив`); `rowTestId` — якорь
 * геометрии строки (`library-genre-row-Детектив`).
 *
 * `React.memo` здесь не микрооптимизация: наведение строки поднимает состояние
 * фокуса в оболочке каталога, и без мемоизации перерисовывались бы все 240
 * строк — панель успевала переехать под курсором.
 */
export const LibraryRow = React.memo(function LibraryRow({
  testId,
  rowTestId,
  hidden,
  focused,
  selectMode,
  selected,
  onSelect,
  onOpen,
  title,
  badges,
  hint,
  selectLabel,
  selectTestId,
}: {
  /** Старый `data-testid` записи — контракт e2e. */
  testId: string;
  /** Новый `data-testid` строки (фокус, выбор, высота). */
  rowTestId?: string;
  hidden?: boolean;
  focused?: boolean;
  selectMode?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  onOpen?: () => void;
  title: React.ReactNode;
  badges?: React.ReactNode;
  /** Одна строка пояснения под именем. */
  hint?: React.ReactNode;
  /** Подпись чекбокса выбора. */
  selectLabel: string;
  selectTestId?: string;
}) {
  const handleClick = () => {
    if (selectMode) onSelect?.();
    else onOpen?.();
  };

  return (
    <div
      data-testid={testId}
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'flex items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-colors',
        catalogRowClass(!!focused, !!selected),
        hidden && 'opacity-60'
      )}
    >
      {selectMode && (
        <Checkbox
          checked={!!selected}
          onCheckedChange={() => onSelect?.()}
          aria-label={selectLabel}
          data-testid={selectTestId}
          className="h-3.5 w-3.5 shrink-0 rounded-[4px] border-zinc-300 dark:border-zinc-600"
        />
      )}

      <button
        type="button"
        data-testid={rowTestId}
        onClick={handleClick}
        aria-pressed={selectMode ? !!selected : undefined}
        className={cn(
          'flex min-w-0 flex-1 flex-col items-start gap-0 text-left',
          focusRingClass,
          'rounded-lg'
        )}
      >
        <span className="flex min-w-0 w-full items-center gap-1.5">
          <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-50">
            {title}
          </span>
          {badges}
        </span>
        {hint ? (
          <span className="w-full truncate text-2xs leading-snug text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </button>
    </div>
  );
});
