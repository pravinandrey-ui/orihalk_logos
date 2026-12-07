/**
 * Форматы конвертов выгрузки и проверка «наш ли это файл».
 *
 * Отдельный модуль, потому что конверты читают два слоя: сам перенос
 * (`workspaceTransfer`) и разбор готовых файлов (`backupRead`). Держать константы
 * в одном из них — значит получить циклический импорт или второй список форматов.
 *
 * Префикс — бренд, поэтому конверты переименованы вместе с приложением;
 * `LEGACY_*` — форматы прежнего имени, которые импорт обязан принимать:
 * пользовательские бэкапы не должны «протухать» после ребрендинга. Обратная
 * совместимость односторонняя: старая версия новый конверт не прочитает.
 */
import { BRAND } from './brand';

export const WORKSPACE_BACKUP_FORMAT = `${BRAND.slug}-workspace`;
export const WORKSPACE_BACKUP_VERSION = 1;
export const BOOK_BACKUP_FORMAT = `${BRAND.slug}-book`;
export const BOOK_BACKUP_VERSION = 1;
export const BOOKS_BACKUP_FORMAT = `${BRAND.slug}-books`;
export const BOOKS_BACKUP_VERSION = 1;
export const AGENTS_BACKUP_FORMAT = `${BRAND.slug}-agents`;
export const AGENTS_BACKUP_VERSION = 1;
export const LIBRARY_OVERLAY_FORMAT = `${BRAND.slug}-library-overlay`;
export const LIBRARY_OVERLAY_VERSION = 1;

/** Конверты прежнего бренда — только на приём. */
export const LEGACY_WORKSPACE_BACKUP_FORMAT = 'ai-author-workspace';
export const LEGACY_BOOK_BACKUP_FORMAT = 'ai-author-book';
export const LEGACY_BOOKS_BACKUP_FORMAT = 'ai-author-books';
export const LEGACY_AGENTS_BACKUP_FORMAT = 'ai-author-agents';
export const LEGACY_LIBRARY_OVERLAY_FORMAT = 'ai-author-library-overlay';

/** Наш ли это конверт (новый или прежний) — общая проверка форматов. */
export function isBackupFormat(format: unknown, current: string, legacy: string): boolean {
  return format === current || format === legacy;
}

/**
 * Версия конверта, которую это приложение умеет читать.
 *
 * Раньше проверялось лишь «это число»: бэкап из будущей версии проходил дальше
 * и падал уже в середине импорта. Теперь версия обязана быть целым числом от 1
 * до текущей — чужие форматы отсекаются на входе.
 */
export function isSupportedBackupVersion(version: unknown, current: number): version is number {
  return (
    typeof version === 'number' &&
    Number.isInteger(version) &&
    version >= 1 &&
    version <= current
  );
}
