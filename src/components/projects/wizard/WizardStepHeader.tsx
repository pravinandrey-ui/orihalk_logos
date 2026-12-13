import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface Props {
  icon: LucideIcon;
  title: string;
  /** Подпись под названием шага: что мастер делает на этом шаге. */
  description?: string;
}

/**
 * Заголовок шага мастера: иконка, название и одна строка пояснения.
 *
 * Вынесен из `SetupWizard`, чтобы файл мастера не рос: вид один на все шаги,
 * поэтому шапка и не должна собираться на месте.
 *
 * Иконка — инлайном, без квадратной подложки: акцентный квадрат на экране
 * один (знак бренда в `WizardHeader`), иначе «цветной квадрат» перестаёт быть
 * указателем на бренд и становится украшением каждого шага.
 */
export const WizardStepHeader: React.FC<Props> = ({ icon: Icon, title, description }) => (
  <div className="flex items-start gap-2.5">
    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
    <div className="min-w-0">
      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>
      <p className="mt-0.5 text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
        {description}
      </p>
    </div>
  </div>
);
