import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Сводка мастера — **обычная строка под сеткой плиток**, а не липкая плашка.
 *
 * Почему переделано: липкая мини-сводка была приклеена к низу области шага и
 * накрывала поля — автор видел «Книга · без названия · 0 авт.», но не видел
 * того, что под ней. Теперь сводка стоит в потоке (ничего не перекрывает), а её
 * краткая копия уезжает в подвал рядом с «Далее».
 */
export interface WizardSummaryItem {
  label: string;
  /** Отмеченный пункт показывается галочкой (логлайн задан и т. п.). */
  done?: boolean;
}

export function WizardSummaryLine({
  items,
  className,
}: {
  items: WizardSummaryItem[];
  className?: string;
}) {
  return (
    <div
      data-testid="wizard-summary-line"
      className={cn(
        'flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-2xl bg-zinc-50 px-3 py-2 text-2xs text-muted-foreground dark:bg-zinc-800/40',
        className
      )}
    >
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`} className="inline-flex min-w-0 items-center gap-1.5">
          {index > 0 && <span className="text-zinc-300 dark:text-zinc-600">·</span>}
          <span
            className={cn(
              'inline-flex min-w-0 items-center gap-1',
              item.done && 'text-success dark:text-success'
            )}
          >
            {item.done && <Check className="h-3 w-3 shrink-0" />}
            {/* Без `truncate`: сводка называет решение, а «…» скрывает как раз
                его. Длинная строка переносится — полоса это позволяет. */}
            <span className="min-w-0 break-words">{item.label}</span>
          </span>
        </span>
      ))}
    </div>
  );
}
