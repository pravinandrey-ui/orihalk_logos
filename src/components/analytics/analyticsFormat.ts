/**
 * Общие классы и форматтеры карточек аналитики.
 *
 * Цвета — только токены (`primary / info / success / warning / danger`) и
 * нейтральная поверхность `zinc`; кегли — из шкалы (`text-2xs / text-xs /
 * text-base`). Это требование `lint:design`: в разметке нет произвольных цветов.
 */

import type { IssueSeverity } from '../../utils/bookIssue';
import type { RangeStatus } from '../../utils/textMetrics';

/** Плоская поверхность карточки раздела. */
export const PANEL =
  'rounded-2xl border border-zinc-200/80 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900';

/** Заголовок внутри карточки. */
export const CARD_TITLE = 'text-sm font-bold text-zinc-900 dark:text-zinc-100';

/** Подпись-пояснение под заголовком. */
export const CARD_HINT = 'text-2xs text-muted-foreground';

/** Токен-цвет по уровню важности замечания. */
export function severityTone(severity: IssueSeverity): { text: string; surface: string } {
  switch (severity) {
    case 'critical':
      return { text: 'text-danger dark:text-danger', surface: 'bg-danger/10 dark:bg-danger/15' };
    case 'warning':
      return { text: 'text-warning dark:text-warning', surface: 'bg-warning/10 dark:bg-warning/15' };
    default:
      return { text: 'text-info dark:text-info', surface: 'bg-info/10 dark:bg-info/15' };
  }
}

/** Токен-цвет по статусу попадания в коридор. */
export function rangeTone(status: RangeStatus): { text: string; bar: string } {
  if (status === 'below') return { text: 'text-warning dark:text-warning', bar: 'bg-warning' };
  if (status === 'above') return { text: 'text-info dark:text-info', bar: 'bg-info' };
  return { text: 'text-success dark:text-success', bar: 'bg-success' };
}

/** Подпись статуса критерия словами — цвет никогда не единственный носитель. */
export function criterionStatusLabel(status: 'ok' | 'fail' | 'unknown'): string {
  if (status === 'ok') return 'в норме';
  if (status === 'fail') return 'просадка';
  return 'нет данных';
}
