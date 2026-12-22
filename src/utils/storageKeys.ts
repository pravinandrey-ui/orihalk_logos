import { BRAND } from './brand';

/**
 * Единственный источник правды по ключам Web Storage.
 *
 * Все живые ключи родились под текущим брендом — карты переименований больше нет
 * (архивные миграции удалены, схема данных v5 — базовая точка отсчёта). Поэтому у
 * ключа ровно два решения: попасть в бэкап (`collectBackupKeys()`) или в
 * `NEVER_BACKUP` с причиной, и быть перечисленным в `KEEP_AS_IS_KEYS` — реестре
 * живых ключей, по которому тест-страж ловит «новый ключ без решения».
 */
const P = BRAND.keyPrefix;

export const STORAGE_KEYS = {
  /** Индекс книг (метаданные для менеджера проектов). */
  booksIndex: `${P}books-index`,
  /** Префикс ключа книги: `book_<id>` (бренда в нём нет). */
  bookPrefix: 'book_',
  /** Промпты агентов: правки встроенных + свои агенты + `__meta`. */
  agents: `${P}agent-prompts`,
  /** v2: настройки API без ключей. */
  settings: `${P}api-settings-v2`,
  /** v2: ключи API на устройстве («Запомнить ключ»). */
  apiKeys: `${P}api-keys-v2`,
  imageApiKeys: `${P}image-api-keys-v1`,
  /** Выбранная тема оформления. */
  theme: `${P}theme`,
  /** Пресеты пайплайнов (zustand persist). */
  pipelines: `${P}pipelines`,
  /** Статистика вызовов API (zustand persist). */
  apiStats: `${P}api-stats`,
  /** Флаг показанного онбординга рабочей зоны. */
  workspaceOnboarded: `${P}workspace-onboarded-v1`,
  /** Флаг одноразового тоста об отсутствии ключа API (sessionStorage). */
  apiKeyToastShown: `${P}api-key-toast-shown-v1`,
  /** «Любимый» внешний чат — чат по умолчанию в диалоге внешнего этапа. */
  externalFavoriteChat: `${P}external-favorite-chat-v1`,
  externalFavoriteImageChat: `${P}external-favorite-image-chat-v1`,
  externalImageCustomUrl: `${P}external-image-custom-url-v1`,
  /** Момент последней выгрузки резервной копии (напоминание в «Проектах»). */
  lastBackupAt: `${P}last-backup-at-v1`,
  /** Сколько глав книги было на момент последней выгрузки бэкапа. */
  backupBaselineChapters: `${P}backup-baseline-chapters-v1`,
  /** Локальный оверлей Библиотеки: свои авторы/жанры/пресеты и правки каталога. */
  library: `${P}library-overlay`,
  /** Сохранённые представления Библиотеки: `{ tab: LibraryView }`. */
  libraryViews: `${P}library-views-v1`,
  /** Выбранный канал мастера импорта Библиотеки (`api` | `external`). */
  libraryImportMode: `${P}library-import-mode-v1`,
  /**
   * Мастер импорта сторонней книги: канал (`api` | `external` | `heuristic`) и
   * глубина анализа (`fast` | `full`) одной записью. Сам разбор живёт отдельным
   * ключом ниже: предпочтение устройства и черновик работы — разные вещи.
   */
  bookImportMode: `${P}book-import-mode-v1`,
  /**
   * Черновик разбора сторонней книги (`utils/bookImport/draft.ts`): шаг,
   * разметка, наборы и результаты. Отдельный ключ с TTL 30 дней и удалением
   * после записи книги — именно поэтому перезагрузка больше не стирает работу,
   * а забытый черновик не занимает квоту вечно. В бэкап не едет: это
   * незавершённая работа устройства, а не данные произведения.
   */
  bookImportDraft: `${P}book-import-draft-v1`,
  /**
   * Префикс черновика редактора: `editor-draft-v1:<bookId>:<chapterId>`
   * (`utils/editorDrafts.ts`). Щит от потери последних набранных символов,
   * когда вкладка/ПК умерли между debounce-сохранениями. Живёт с TTL 7 дней и
   * чистится при чтении; в бэкап не едет: это незавершённая работа устройства,
   * а не данные произведения.
   */
  editorDraftPrefix: `${P}editor-draft-v1:`,
  /** Каталог моделей, актуализированный из API провайдеров (кэш последнего ответа). */
  modelsCache: `${P}models-cache-v1`,
  /** Набор счётчиков объёма (слова / знаки / авторские листы). */
  volumeCounters: `${P}volume-counters-v1`,
  /** Настройки редактора одной записью: режим показа и панель форматирования. */
  editorPrefs: `${P}editor-prefs-v1`,
  /** Последний свой https-адрес встроенного чата (custom-профиль). */
  chatCustomUrl: `${P}chat-custom-url-v1`,
  /** Представление браузера для встроенных чатов: профили по id чата. */
  chatBrowserProfiles: `${P}chat-browser-profiles-v1`,
  /**
   * Настройки генерации, которые меняют содержимое промпта: сейчас — число идей
   * продолжения (3–9). В отличие от `editorPrefs` это решение о результате
   * книги, поэтому ключ входит в бэкап (`utils/generationPrefs.ts`).
   */
  generationPrefs: `${P}generation-prefs-v1`,
  /** Тумблеры уведомлений о причинах: отключённые книги и главы. */
  notifyPrefs: `${P}issue-notify-v1`,
  /** Свёрнутые секции правой панели — привычка чтения на устройстве. */
  contextSections: `${P}context-sections-v1`,
  /**
   * Что автор уже видел в разделах правой области (`utils/contextSeen.ts`):
   * счётчики изменений на значках — подсказка внимания на устройстве.
   */
  contextSeen: `${P}context-seen-v1`,
  /**
   * Настройки прогона, запоминаемые на устройстве: сейчас — галочка «Пропускать
   * ревизию, если замечаний нет». Это решение автора о расходе токенов, а не
   * свойство книги.
   */
  runPrefs: `${P}run-prefs-v1`,
  /**
   * Настройки обновления на устройстве: тумблер автопроверки, время последней
   * проверки, отложенная версия и флаг «установлено как приложение». Это
   * свойство **устройства**, а не книги: ключ в `NEVER_BACKUP`.
   */
  updates: `${P}updates-v1`,
  /** Плотность интерфейса (`auto` | `full` | `compact`) — `utils/uiDensity.ts`. */
  uiDensity: `${P}ui-density-v1`,
  /** Масштаб текста и интерфейса — `utils/interfaceScale.ts`. */
  interfaceScale: `${P}interface-scale-v1`,
  /** Сложность интерфейса (лёгкий/стандартный/расширенный) — `utils/interfaceMode.ts`. */
  interfaceComplexity: `${P}interface-complexity-v1`,
  /** Свёрнутая левая панель рабочей зоны — привычка устройства. */
  workspaceSidebarCollapsed: `${P}workspace-sidebar-collapsed-v1`,
  /** Ширины левой панели и колонки заметок — привычка устройства. */
  workspacePanelWidths: `${P}workspace-panel-widths-v1`,
  /** Устройство и последние общие отпечатки синхронизации — `utils/sync.ts`. */
  syncState: `${P}sync-state-v1`,
  /** Выбор книг и состава для синхронизации — `utils/sync.ts`. */
  syncSettings: `${P}sync-settings-v1`,
  /**
   * Флаг первого запуска на новом бэкенде: по нему одноразовый перенос записей
   * из localStorage в IndexedDB идемпотентен (`storage/localStorageImport.ts`).
   * Живёт в самом хранилище, не в localStorage.
   */
  storageMeta: '__storage_meta__',
  /**
   * Кольцевой журнал ошибок приложения (sessionStorage, `utils/errorReporter.ts`).
   * Живёт только в текущей вкладке: после закрытия не нужен.
   */
  errorLog: `${P}error-log-v1`,
  /**
   * Зеркало книги на диск включено (OPFS + выбранная папка). Настройка
   * переносится вместе с рабочим пространством: это решение автора о
   * сохранности рукописи, а не свойство экрана.
   */
  mirrorEnabled: `${P}mirror-enabled-v1`,
  /**
   * Подпись выбранной папки зеркала («Рукописи/Орихалк»). Сам handle папки —
   * не KV-ключ, а запись IndexedDB (`storage/mirrorHandleStore.ts`): его нельзя
   * сериализовать в строку, и страж ключей его не видит.
   */
  mirrorFolderLabel: `${P}mirror-folder-label-v1`,
  /**
   * Путь выбранной папки в десктопной сборке. Это привычка **этой машины**:
   * путь имеет смысл только там, где папка существует, поэтому ключ в
   * `KEEP_AS_IS_KEYS` и `NEVER_BACKUP`. В браузере вместо пути живёт handle в
   * IndexedDB (`storage/mirrorHandleStore.ts`).
   */
  mirrorFolderPath: `${P}mirror-folder-path-v1`,
  /**
   * Суточная копия **всего** пространства в той же папке (подпапка
   * «Пространство», `utils/workspaceCopies.ts`). Тумблер — решение автора о
   * сохранности данных, поэтому переезжает вместе с пространством.
   */
  workspaceCopy: `${P}workspace-copy-v1`,
  /**
   * Отпечаток библиотеки и имя последней суточной копии: по нему старт не
   * переписывает копию, если книги с тех пор не менялись. Бухгалтерия этой
   * машины, на другое устройство не переезжает (`NEVER_BACKUP`).
   */
  workspaceCopyStamp: `${P}workspace-copy-stamp-v1`,
  /**
   * Последнее место работы в текущей вкладке: раздел, книга, глава
   * (`utils/workspaceSession.ts`, sessionStorage). Перезагрузка возвращает на ту
   * же главу, а новый запуск приложения начинается с «Книг»: сессия вкладки
   * живёт до её закрытия, поэтому ключ в `NEVER_BACKUP`.
   */
  workspaceSession: `${P}workspace-session-v1`,
} as const;

/** Ключ книги по её id. */
export function bookKey(id: string): string {
  return `${STORAGE_KEYS.bookPrefix}${id}`;
}

/**
 * Живые ключи реестра. Переименований нет: все они появились уже под текущим
 * брендом. Список существует ради стража `storageKeysCoverage.test.ts` — новый
 * ключ без строки здесь означает «решение не принято».
 *
 * `bookPrefix` и `storageMeta` сюда не входят: первый — префикс, а не ключ,
 * второй — служебная запись самого хранилища.
 */
export const KEEP_AS_IS_KEYS = [
  'booksIndex',
  'agents',
  'settings',
  'apiKeys',
  'imageApiKeys',
  'theme',
  'pipelines',
  'apiStats',
  'workspaceOnboarded',
  'apiKeyToastShown',
  'externalFavoriteChat',
  'externalFavoriteImageChat',
  'externalImageCustomUrl',
  'lastBackupAt',
  'backupBaselineChapters',
  'library',
  'libraryViews',
  'libraryImportMode',
  'bookImportMode',
  'bookImportDraft',
  'editorDraftPrefix',
  'modelsCache',
  'volumeCounters',
  'editorPrefs',
  'chatCustomUrl',
  'chatBrowserProfiles',
  'generationPrefs',
  'notifyPrefs',
  'contextSections',
  'contextSeen',
  'runPrefs',
  'updates',
  'uiDensity',
  'interfaceScale',
  'interfaceComplexity',
  'workspaceSidebarCollapsed',
  'workspacePanelWidths',
  'syncState',
  'syncSettings',
  'errorLog',
  'mirrorEnabled',
  'mirrorFolderLabel',
  'mirrorFolderPath',
  'workspaceCopy',
  'workspaceCopyStamp',
  'workspaceSession',
] as const;

/** Служебные ключи самого хранилища: не данные приложения и не бэкап. */
export const STORAGE_INTERNAL_KEYS = ['bookPrefix', 'storageMeta'] as const;
