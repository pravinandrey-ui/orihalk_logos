/**
 * Шаги мастера импорта книги — единственный список.
 *
 * Живёт отдельным модулем, а не рядом с `SessionStepper`: компонентный файл
 * экспортирует только компоненты (иначе `react-refresh` теряет границу
 * горячей замены). Реэкспорт значения из `.tsx` предупреждение не снимает
 * (см. `docs/LINT_FIXES.md`).
 */
import type { BookImportStep } from '../../../types/bookImport';

export const BOOK_IMPORT_STEPS: Array<{ id: BookImportStep; label: string }> = [
  { id: 'file', label: 'Файл' },
  { id: 'chapters', label: 'Главы' },
  { id: 'style', label: 'Стиль' },
  { id: 'analysis', label: 'Анализ' },
  { id: 'review', label: 'Результат' },
  { id: 'done', label: 'Готово' },
];
