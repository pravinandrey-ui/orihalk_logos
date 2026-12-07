import { emitAppCommand } from './commandBus';
import type { LibraryImportOrigin, LibraryImportRequest } from '../types/libraryImport';
import type { PromptWorkshopRequest } from '../types/promptWorkshop';
import type { WorkshopTab } from '../types/promptWorkshop';

/**
 * Запуск мастера импорта Библиотеки из любого места приложения.
 *
 * Мастер смонтирован на корне (`LibraryImportHost`), поэтому вместо локального
 * состояния панели мы отправляем команду: открытие из мастера настройки книги или
 * селектора стиля не размонтирует их форму, а вкладка «Детали» не переключается.
 */
export function emitLibraryImport(request: LibraryImportRequest): void {
  emitAppCommand({ type: 'open-library-import', request });
}

/** Точечное обогащение жанра: строка Библиотеки, чип пикера, «Все жанры». */
export function emitGenreEnrichment(
  genre: string,
  origin: LibraryImportOrigin = 'workspace'
): void {
  const name = genre.trim();
  if (!name) return;
  emitLibraryImport({ kind: 'genres', mode: 'enrich', targets: [name], origin });
}

/** Deep-link в «Промпт-мастерскую» на нужную под-вкладку. */
export function emitWorkshop(workshop: PromptWorkshopRequest): void {
  emitAppCommand({ type: 'open-agent-tab', tab: 'external', workshop });
}

/** Открыть настройки API (мастеру нужен ключ, чтобы генерировать самому). */
export function emitApiSettings(): void {
  emitAppCommand({ type: 'open-api-settings' });
}

/** Под-вкладка мастерской, отвечающая за промпт этого типа записи. */
export function workshopTabForImport(kind: LibraryImportRequest['kind']): WorkshopTab {
  return kind === 'genres' ? 'genre' : 'style';
}

/** Подпись ссылки в мастерскую для конкретного типа записи. */
export function workshopLabelForImport(kind: LibraryImportRequest['kind']): string {
  return kind === 'genres' ? 'Настроить промпт жанров' : 'Настроить промпт стиля';
}
