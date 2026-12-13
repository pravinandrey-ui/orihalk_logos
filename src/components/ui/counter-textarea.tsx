import { useId } from 'react';
import { cn } from '@/lib/utils';
import { Label } from './label';
import { Textarea } from './textarea';

/**
 * Поле с подписью и счётчиком — один контрол на все свободные тексты с пределом.
 *
 * Почему контрол, а не «`Textarea` + `span` по месту»: подпись, счётчик и обрезка
 * расходились по формату и по числу. Счётчик показывает «N / MAX», а не «N» —
 * иначе предел поля не виден, пока не упрёшься в него.
 *
 * Значение длиннее предела не обрезается: `maxLength` не даёт печатать дальше,
 * но уже сохранённый текст не трогает (иначе загрузка книги молча теряла бы
 * хвост). Счётчик в этом случае подсвечивается — автор видит расхождение сам.
 */
export interface CounterTextareaProps {
  /** Видимая подпись поля. Нет подписи — поле подписано `ariaLabel`. */
  label?: string;
  /** Доступное имя, когда подпись рисует вызывающий (или её нет). */
  ariaLabel?: string;
  value: string;
  onValueChange: (value: string) => void;
  maxLength: number;
  rows?: number;
  placeholder?: string;
  /** Строка пояснения под полем. */
  hint?: string;
  /** `data-testid` поля ввода (счётчик получает суффикс `-counter`). */
  testId?: string;
  className?: string;
  textareaClassName?: string;
}

export function CounterTextarea({
  label,
  ariaLabel,
  value,
  onValueChange,
  maxLength,
  rows = 3,
  placeholder,
  hint,
  testId,
  className,
  textareaClassName,
}: CounterTextareaProps) {
  const generatedId = useId();
  const id = `counter-textarea-${generatedId}`;
  const over = value.length > maxLength;

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-end justify-between gap-2">
        {label ? (
          <Label
            htmlFor={id}
            className="text-2xs font-medium text-muted-foreground"
          >
            {label}
          </Label>
        ) : (
          <span />
        )}
        <span
          data-testid={testId ? `${testId}-counter` : undefined}
          className={cn(
            'shrink-0 text-2xs tabular-nums',
            over ? 'font-semibold text-warning' : 'text-muted-foreground'
          )}
        >
          {value.length} / {maxLength}
        </span>
      </div>
      <Textarea
        id={id}
        value={value}
        onChange={event => onValueChange(event.target.value)}
        maxLength={maxLength}
        rows={rows}
        placeholder={placeholder}
        aria-label={label ?? ariaLabel}
        data-testid={testId}
        className={cn('rounded-xl text-xs leading-relaxed', textareaClassName)}
      />
      {hint && <p className="text-2xs leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}
