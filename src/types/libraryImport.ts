/**
 * Контракт запуска мастера импорта Библиотеки.
 *
 * Мастер живёт на корне приложения (`LibraryImportHost`), поэтому «откуда и зачем
 * его открыли» передаётся данными, а не пропсами конкретной панели: тип сущности,
 * режим и цели-записи. Один и тот же запрос приходит из шапки Библиотеки, из строки
 * жанра/пресета и из пикера жанров в мастере настройки книги.
 *
 * Каталога авторов больше нет: импорт работает для двух типов — жанры и пресеты
 * (манеры).
 */

/** Что импортируем: жанры или пресеты (манеры). */
export type LibraryImportKind = 'genres' | 'presets';

/** Канал получения ответа: API провайдера или ручной внешний чат. */
export type LibraryImportChannel = 'api' | 'external';

/**
 * Режим записи: создать новые (`create`), обогатить существующие (`enrich`) или
 * создать похожие на выбранные (`similar`).
 */
export type LibraryImportMode = 'create' | 'enrich' | 'similar';

/** Точка входа — для подписи «откуда пришли» и подсказок в шапке мастера. */
export type LibraryImportOrigin = 'library' | 'library-row' | 'workspace' | 'setup-wizard';

export interface LibraryImportRequest {
  kind: LibraryImportKind;
  /** Режим по умолчанию; без него мастер открывается в `create`. */
  mode?: LibraryImportMode;
  /** Имена целевых записей (жанр, пресет) — уже отмечены в шаге «Параметры». */
  targets?: string[];
  origin?: LibraryImportOrigin;
}
