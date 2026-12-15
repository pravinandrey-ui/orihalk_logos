/**
 * Структурные типы зеркала: File System Access API и OPFS.
 *
 * Свои интерфейсы, а не `lib.dom`: `showDirectoryPicker` и
 * `FileSystemFileHandle.createWritable` в стандартных типах TypeScript
 * отсутствуют (экспериментальные API), а `skipLibCheck` не помогает — полей
 * просто нет. Структурное описание заодно даёт тестам возможность подставить
 * фейковые каталоги без приведения `any`.
 */

/** Поток записи файла (`createWritable`). */
export interface MirrorWritable {
  write(data: string): Promise<void>;
  truncate?(size: number): Promise<void>;
  close(): Promise<void>;
}

/** Файл в OPFS или в выбранной папке. */
export interface MirrorFileHandle {
  name: string;
  kind: 'file';
  createWritable(options?: { keepExistingData?: boolean }): Promise<MirrorWritable>;
  /** Атомарное переименование. Есть только в Chromium. */
  move?(parent: MirrorDirHandle, name: string): Promise<void>;
  /**
   * Чтение файла: нужно, чтобы строка состояния показывала время последней
   * записи после перезагрузки (`readMirrorMeta`), а не только факт этой сессии.
   */
  getFile?(): Promise<{ text(): Promise<string>; size?: number }>;
}

/** Каталог в OPFS или выбранная автором папка. */
export interface MirrorDirHandle {
  name: string;
  kind: 'directory';
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<MirrorDirHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<MirrorFileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  /** Перечисление содержимого (OPFS и Chromium). */
  entries?(): AsyncIterableIterator<[string, MirrorFileHandle | MirrorDirHandle]>;
  queryPermission?(descriptor?: {
    mode?: 'read' | 'readwrite';
  }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(descriptor?: {
    mode?: 'read' | 'readwrite';
  }): Promise<'granted' | 'denied' | 'prompt'>;
}

/**
 * Папка на диске — интерфейс, а не ветка в каждом вызове.
 *
 * Две реализации: браузерная (`FileSystemHandle` + `showDirectoryPicker`) и
 * десктопная (команды Rust через `invoke`). Зеркало и копия пространства
 * говорят с этим швом, поэтому «где папка» решается в одном месте, а не в
 * каждом вызове записи.
 */
export interface FolderChannel {
  /** Подпись папки для интерфейса: «Рукописи/Орихалк Логос» или путь на диске. */
  label: string;
  /** Записать файл в корень «Орихалк Логос» — атомарно, без половины рукописи. */
  write(name: string, content: string): Promise<void>;
  /**
   * Удалить файл из корня «Орихалк Логос». Нужно уборке после переименования
   * книги: имя файла — производная названия, поэтому без удаления в папке
   * остаются две копии одной книги.
   */
  remove?(name: string): Promise<void>;
  /** Перечислить файлы корня — по списку и находится старый файл книги. */
  list?(): Promise<string[]>;
  /**
   * Прочитать файл корня. Нужно, чтобы не затереть более новую версию,
   * появившуюся в папке вне приложения (другая машина, облачная синхронизация).
   */
  read?(name: string): Promise<string | null>;
}

/** Состояние зеркала для плашки «Сохранение и копии». */
export type MirrorState = 'unsupported' | 'off' | 'idle' | 'writing' | 'error';

/** Снимок состояния очереди зеркала (одно место правды для UI). */
export interface MirrorSnapshot {
  state: MirrorState;
  /** Момент последней успешной записи (`null` — ещё не писали). */
  lastSyncedAt: number | null;
  /** Текст последней ошибки — показывается в плашке. */
  error: string | null;
  /** Причина последней записи: `pagehide`, `chapter-done`, `folder-picked`… */
  lastReason: string | null;
  /**
   * Итог записи **в папку автора** в последний проход: `false` — папка есть, но
   * файл в неё не лёг (нет разрешения, диск, каталог). `null` — папки не было
   * или записи ещё не было.
   *
   * Отдельное поле, потому что OPFS пишется всегда: без него «записано»
   * относилось бы к браузеру, а провал записи в папку оставался бы невидимым.
   */
  folderWritten: boolean | null;
  /**
   * В папке автора найдена более новая версия книги: запись в папку пропущена,
   * локальная рукопись не тронута. Требуется осознанное восстановление.
   */
  folderConflict: boolean;
}
