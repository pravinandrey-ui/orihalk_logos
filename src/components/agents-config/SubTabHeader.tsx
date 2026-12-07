import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { SECTION_HINT, SUB_TAB_CARD } from '../layout/sectionChrome';

export interface SubTabHeaderProps {
  /** Глиф под-вкладки: он же в акцентном квадрате шапки. */
  icon: LucideIcon;
  /** Имя под-вкладки — печатается только для скринридера: видимое имя даёт таб. */
  title: string;
  /** Одна строка пояснения: что здесь делают. */
  hint: string;
  /** Справа: главное действие и меню `⋯`. */
  actions?: React.ReactNode;
  /** Под пояснением: состояние объекта (например «Мир — внешний чат»). */
  badge?: React.ReactNode;
  testId?: string;
}

/**
 * Шапка под-вкладки «Деталей» — **одна** на все три под-вкладки.
 *
 * Видимое имя под-вкладки печатает `SegmentedControl` выше, поэтому `h2` здесь
 * `sr-only`: второй заголовок той же фразы — та самая третья ступень, из-за
 * которой «Пайплайны» стояли дважды. `h2` не удалён намеренно: на него и на
 * текстовые локаторы по `heading` опираются e2e.
 */
export const SubTabHeader: React.FC<SubTabHeaderProps> = ({
  icon: Icon,
  title,
  hint,
  actions,
  badge,
  testId,
}) => (
  <div className={SUB_TAB_CARD} data-testid={testId}>
    <div className="flex min-w-0 items-start gap-2">
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary dark:bg-primary/15"
      >
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 space-y-1">
        <h2 className="sr-only">{title}</h2>
        <p className={SECTION_HINT}>{hint}</p>
        {badge}
      </div>
    </div>
    {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
  </div>
);
