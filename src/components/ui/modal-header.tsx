import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Тон квадрата шапки: он не «наряд», а сигнал. Обычный модал — `primary`,
 * предупреждение — `warning`, необратимое действие — `danger`, успех — `success`.
 */
export type ModalIconTone = 'primary' | 'warning' | 'danger' | 'success' | 'muted';

const TONES: Record<ModalIconTone, string> = {
  primary: 'bg-primary/10 text-primary dark:bg-primary/15',
  warning: 'bg-warning/10 text-warning dark:bg-warning/15',
  danger: 'bg-danger/10 text-danger dark:bg-danger/15',
  success: 'bg-success/10 text-success dark:bg-success/15',
  muted: 'bg-zinc-100 text-muted-foreground dark:bg-zinc-800 dark:text-zinc-300',
};

interface ModalHeaderIconProps {
  tone?: ModalIconTone;
  /** Только глиф 20px: `<BookOpen className="h-5 w-5" />`. Подложку рисует оболочка. */
  children: React.ReactNode;
}

/**
 * Квадрат 36×36 слева от названия диалога — **единственный** владелец этой плашки.
 *
 * Раньше каждая модалка передавала готовую подложку (`p-2.5 rounded-2xl bg-primary/10`),
 * и вид шапки зависел от того, кто её собрал: где-то квадрат был, где-то просто
 * иконка. Теперь `ModalShell.icon` принимает глиф, а квадрат рисует оболочка —
 * одинаково на десктопе (`ModalShell`) и на телефоне (`MobileSheet`).
 *
 * `data-testid` нужен e2e: «иконка и название на одной линии» проверяется по
 * пересечению вертикальных границ, а не на глаз.
 */
export const ModalHeaderIcon: React.FC<ModalHeaderIconProps> = ({ tone = 'primary', children }) => (
  <span
    data-testid="modal-header-icon"
    className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl', TONES[tone])}
  >
    {children}
  </span>
);

/**
 * Строка шапки диалога: квадрат, название и одна строка пояснения.
 *
 * `items-center` выравнивает квадрат по текстовому блоку: без пояснения — ровно
 * по названию, с пояснением — по блоку «название + строка». Высота названия не
 * фиксируется, поэтому длинный заголовок в две строки не наезжает на описание.
 */
export const modalHeaderRowClass = 'flex items-center gap-3 border-b border-border px-6 py-4 pr-14 text-left';
export const modalHeaderTitleClass = 'text-base font-semibold leading-tight text-foreground';
export const modalHeaderDescriptionClass = 'mt-0.5 text-xs leading-relaxed text-muted-foreground';
