import type { ManuscriptFormat } from '../../utils/manuscriptExport';
import type { ImportKind } from '../../utils/workspaceTransfer';

/**
 * Константы мастера «Импорт и экспорт».
 *
 * Вынесены из `TransferWizard.tsx` отдельным модулем: компонентный файл,
 * экспортирующий значения, ломает границу fast-refresh (ESLint
 * `react-refresh/only-export-components`). Здесь только данные — ни одного
 * компонента, поэтому правило молчит, а бюджет самого мастера освобождается.
 */

/** Вкладка мастера: выгрузка или загрузка. */
export type TransferTab = 'export' | 'import';

/** Режим упаковки книг: один JSON на все выбранные или по файлу на каждую. */
export type PackMode = 'single' | 'perFile';

export const FORMATS: Array<{ id: ManuscriptFormat; label: string; hint: string }> = [
  { id: 'markdown', label: 'Markdown (.md)', hint: 'С оглавлением' },
  { id: 'txt', label: 'Текст (.txt)', hint: 'Чистая проза' },
  { id: 'html', label: 'HTML (.html)', hint: 'Для чтения и печати' },
  { id: 'fb2', label: 'FB2 (.fb2)', hint: 'Для читалок' },
  { id: 'epub', label: 'EPUB (.epub)', hint: 'Архив для читалок' },
  { id: 'docx', label: 'DOCX (.docx)', hint: 'Для Word; картинки — пометкой' },
];

export const PACK_MODES: Array<{ id: PackMode; label: string }> = [
  { id: 'single', label: 'Один файл со всеми книгами' },
  { id: 'perFile', label: 'По файлу на каждую книгу' },
];

export const IMPORT_KIND_LABELS: Record<ImportKind, string> = {
  book: 'Книга',
  books: 'Набор книг',
  agents: 'Агенты',
  workspace: 'Полный бэкап',
  library: 'Библиотека',
  unknown: 'Неизвестно',
};

/**
 * Стратегии импорта набора книг при совпадениях с текущей библиотекой.
 *
 * «Обновить» — осознанно разрушающая операция, поэтому её выбор описан словами,
 * а не одним словом «обновить»: автор видит, что книга в библиотеке будет
 * перезаписана.
 */
export const BOOKS_IMPORT_STRATEGIES: Array<{
  id: 'update' | 'copy';
  label: string;
  hint: string;
}> = [
  {
    id: 'update',
    label: 'Обновить существующие',
    hint: 'Книги с тем же id перезапишутся данными из файла — правки в библиотеке пропадут.',
  },
  {
    id: 'copy',
    label: 'Добавить копиями',
    hint: 'Новые id, ничего не затирается — в библиотеке появятся дубли.',
  },
];

/** Заголовок блока совпадений и подпись к списку. */
export const BOOKS_IMPORT_COLLISIONS_TITLE = 'Совпадения с текущей библиотекой';
export const BOOKS_IMPORT_COLLISIONS_HINT =
  'Эти книги уже есть в библиотеке — выберите, что с ними делать.';

/** Задержка между каскадными скачиваниями: браузер их иначе может блокировать. */
export const FILE_DOWNLOAD_DELAY_MS = 300;
