import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Вложенный подраздел внутри плитки мастера.
 *
 * Плитка уже даёт рамку, радиус и отступы — вложенная карточка рисовала бы
 * вторую рамку и второй ритм. Здесь только заголовок верхним регистром и
 * содержимое: пресеты режимов, этапы, свои агенты, расход.
 */
export const WizardSection: React.FC<{
  title: string;
  /** Одна строка пояснения под заголовком. */
  hint?: string;
  className?: string;
  testId?: string;
  children?: ReactNode;
}> = ({ title, hint, className, testId, children }) => (
  <section data-testid={testId} className={cn('space-y-2', className)}>
    <span className="block text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
      {title}
    </span>
    {hint && <p className="text-2xs leading-snug text-muted-foreground">{hint}</p>}
    {children}
  </section>
);
