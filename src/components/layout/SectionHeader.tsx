import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  SECTION_ACTIONS,
  SECTION_CARD,
  SECTION_HINT,
  SECTION_ICON,
  SECTION_TITLE,
} from './sectionChrome';

/**
 * Шапка раздела — **одна** на все пять разделов приложения.
 *
 * Состав: акцентный квадрат `bg-primary/10` с пиктограммой раздела, заголовок
 * `text-xl font-bold` (всегда `h1`: страница без заголовка первого уровня — это
 * дефект разметки, а не экономия) и одна строка пояснения. Справа — слот
 * действий: не более одного основного действия и одно меню `⋯`.
 *
 * Пиктограмма — та же, что у раздела в шапке приложения. Поэтому `icon`
 * передаётся снаружи: раздел владеет своей иконкой, шапка — геометрией.
 * Повтор пиктограммы внутри `h1` запрещён (так «Детали» рисовали квадрат и
 * `Layers` рядом с названием одновременно).
 */
export const SectionHeader: React.FC<{
  /** Пиктограмма раздела (та же, что в навигации). */
  icon: LucideIcon;
  /** Заголовок страницы. */
  title: React.ReactNode;
  /** Одна строка пояснения под заголовком. */
  hint?: React.ReactNode;
  /** Действия шапки: одно основное действие и/или меню `⋯`. */
  actions?: React.ReactNode;
  /** `data-testid` карточки шапки — для e2e-замеров. */
  testId?: string;
}> = ({ icon: Icon, title, hint, actions, testId }) => (
  <header data-testid={testId} className={SECTION_CARD}>
    <div className="flex min-w-0 items-center gap-3">
      <div className={cn('shrink-0', SECTION_ICON)}>
        <Icon className="h-6 w-6" />
      </div>
      <div className="min-w-0">
        <h1 className={SECTION_TITLE}>{title}</h1>
        {hint ? <p className={cn('mt-0.5', SECTION_HINT)}>{hint}</p> : null}
      </div>
    </div>
    {actions ? <div className={SECTION_ACTIONS}>{actions}</div> : null}
  </header>
);
