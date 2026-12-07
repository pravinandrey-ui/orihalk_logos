import type { TransferTab } from './transferConstants';

/**
 * Утилиты мастера «Импорт и экспорт»: пауза между скачиваниями и нормализация
 * вкладки. Живут отдельно от компонента по той же причине, что и константы —
 * `.tsx` держит только компоненты.
 */

export const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Вкладка мастера — только `'export' | 'import'`. Любое другое значение (например,
 * событие клика, прилетевшее первым аргументом) откатывается к «Экспорту».
 */
export function normalizeTab(value: TransferTab | undefined): TransferTab {
  return value === 'import' ? 'import' : 'export';
}
