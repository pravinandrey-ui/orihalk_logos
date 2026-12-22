import { Book } from '../types/book';
import type { BookAsset } from '../types/cover';
import { AgentConfig } from '../types/agent';
import { DEFAULT_PIPELINE_ID, Pipeline } from '../types/pipeline';
import { PROMPT_SET_IDS, normalizePromptSetId, type PromptSetId } from '../agents/prompts/sets';
import { LibraryOverlay } from './catalogOverlay';
import { canonicalBookTitle } from './booksImportCollisions';
import { stampBookSchema } from '../data/bookSchema';
import { countLabel } from './pluralize';
import { parseImageMarker } from './editorMarkup';
import {
  deleteBookFromStorage,
  getBookById,
  getBookList,
  saveBookToStorage,
  withBookHistories,
} from './storage';
import { hasValidChapters } from './bookJsonTransfer';
import {
  AGENTS_BACKUP_FORMAT,
  AGENTS_BACKUP_VERSION,
  BOOKS_BACKUP_FORMAT,
  BOOKS_BACKUP_VERSION,
  BOOK_BACKUP_FORMAT,
  BOOK_BACKUP_VERSION,
  WORKSPACE_BACKUP_FORMAT,
  WORKSPACE_BACKUP_VERSION,
} from './backupFormats';
import {
  isAgentsBackup,
  isBookBackup,
  isBooksBackup,
  isWorkspaceBackup,
  readAgentsBackup,
  readBookBackup,
  readBackupAssets,
  readBooksBackup,
} from './backupRead';
import { listAssets, queueAsset } from './storage/assetStore';
import {
  isLibraryOverlayBackup,
  readLibraryOverlayJson,
  sanitizeOverlay,
} from './libraryOverlayTransfer';
import { getString, setString } from './localStore';
import { getGenerationPrefs, setIdeasCount } from './generationPrefs';
import { getBoolPref, setBoolPref } from './uiPrefs';
import { STORAGE_KEYS } from './storageKeys';
import { useAgentStore } from '../stores/useAgentStore';
import { API_HISTORY_LIMIT, useApiStatsStore, type ApiCallRecord } from '../stores/useApiStatsStore';
import { applyBackupStats, buildBackupStats, type WorkspaceBackupStats } from './workspaceBackupStats';
import { useBookStore } from '../stores/useBookStore';
import { useLibraryStore } from '../stores/useLibraryStore';
import { usePipelineStore } from '../stores/usePipelineStore';
import { useSettingsStore, type NonSecretSettings } from '../stores/useSettingsStore';
import { useThemeStore } from '../stores/useThemeStore';
import { isTheme, type Theme } from './theme';

/**
 * Конверты и их разбор живут по своим швам (`backupFormats` / `backupRead`);
 * реэкспорт сохраняет прежнюю точку входа для UI и тестов.
 */
export * from './backupFormats';
export { readAgentsBackup, readBookBackup, readBooksBackup } from './backupRead';

/**
 * Совпадения набора книг с библиотекой и перенос Библиотеки — тоже отдельные
 * швы (`booksImportCollisions` / `libraryOverlayTransfer`): первый ничего не
 * пишет, второй владеет оверлеем каталога. Реэкспорт — прежняя точка входа.
 */
export {
  canonicalBookTitle,
  findBooksImportCollisions,
  type BooksImportCollision,
} from './booksImportCollisions';
export * from './libraryOverlayTransfer';

/**
 * Дополнительные данные уровня пространства, которые по желанию включаются в
 * бэкап: не-секретные настройки, тема/предпочтения и журнал вызовов API. Все
 * поля аддитивные и опциональные — старые конверты импортируются как раньше.
 */
interface TransferExtras {
  /** Снимок настроек без ключей API (`useSettingsStore.exportNonSecretSettings`). */
  settings?: NonSecretSettings;
  /** Тема оформления, избранный внешний чат и флаг онбординга. */
  preferences?: TransferPreferences;
  /** Последние вызовы API (журнал, до `API_HISTORY_LIMIT` записей). */
  journal?: ApiCallRecord[];
}

/** Тема и локальные предпочтения пользователя — часть extras бэкапа. */
interface TransferPreferences {
  theme?: Theme;
  externalFavoriteChat?: string | null;
  workspaceOnboarded?: boolean;
  /** Включено ли зеркало рукописи: решение о сохранности данных. */
  mirrorEnabled?: boolean;
  /** Подпись выбранной папки (не путь и не handle — они не переносимы). */
  mirrorFolderLabel?: string | null;
  /** Включена ли суточная копия пространства. */
  workspaceCopy?: boolean;
  /**
   * Число идей продолжения (3–9). В отличие от прочих предпочтений это не
   * привычка экрана, а параметр задания модели, поэтому переезжает с
   * пространством (`utils/generationPrefs.ts`).
   */
  ideasCount?: number;
}

/** Выбор пользователя: какие группы дополнительных данных включить в выгрузку. */
export interface TransferExtrasSelection {
  settings?: boolean;
  preferences?: boolean;
  journal?: boolean;
}

/**
 * Настройки выгрузки полного пространства. Ручной бэкап оставляет прежний вид
 * (полные истории, pretty-print); суточная копия пользуется лёгким режимом.
 */
export interface WorkspaceExportOptions {
  extras?: TransferExtrasSelection;
  /**
   * Дотягивать полные цепочки версий из записей снимков. По умолчанию `true`.
   * `false` оставляет в книге только «хвост» журнала: актуальный текст и последний
   * срез есть, а старые версии остаются лишь в самом приложении. Это осознанный
   * компромисс суточной копии — она страхует рукопись, а не архив версий.
   */
  histories?: boolean;
  /** Без отступов: суточная копия заметно меньше и быстрее сериализуется. */
  compact?: boolean;
}

/**
 * Конверт выгрузки одной книги: `format`/`version`/`exportedAt` + сама книга.
 * Импорт принимает и конверт, и «сырой» JSON книги старых версий.
 */
export interface BookBackup extends TransferExtras {
  format: string;
  version: number;
  exportedAt: number;
  book: Book;
  /** Вложения книги (обложка, иллюстрации) — аддитивное поле новых бэкапов. */
  assets?: BookAsset[];
}

/**
 * Конверт выгрузки набора книг: одна или несколько книг в одном файле
 * (`format = <slug>-books`). Используется, когда в мастере выбрано больше
 * одной книги и режим упаковки «один файл со всеми книгами».
 */
export interface BooksBackup extends TransferExtras {
  format: string;
  version: number;
  exportedAt: number;
  books: Book[];
  /** Вложения всех книг набора (обложки, иллюстрации). */
  assets?: BookAsset[];
}

/**
 * Поля «Промпт-мастерской» в бэкапе: обёртка внешнего промпта (глобальный +
 * per-chat + per-agent), шаблон промпта идей и шаблон промпта стиля. Все поля
 * аддитивны и опциональны — старые бэкапы без них импортируются как раньше.
 */
interface PromptTemplatesBackup {
  externalPromptTemplate?: unknown;
  briefPromptTemplate?: string | null;
  stylePromptTemplate?: string | null;
  /** Шаблон промпта импорта/обогащения жанров. */
  genrePromptTemplate?: string | null;
}

/** Конверт выгрузки промптов и настроек агентов (тот же принцип версионирования). */
/**
 * Агенты в бэкапе: новый формат пишет конфиги **по наборам** (`{ base, collection }`),
 * старый файл содержит плоский список агентов — он читается как базовый набор.
 */
export type AgentsBackupPayload =
  | Partial<Record<PromptSetId, Record<string, AgentConfig>>>
  | Record<string, AgentConfig>;

export interface AgentsBackup extends PromptTemplatesBackup {
  format: string;
  version: number;
  exportedAt: number;
  agents: AgentsBackupPayload;
}

/** Сводная статистика бэкапа живёт отдельным модулем (`workspaceBackupStats`). */
export type { WorkspaceBackupStats } from './workspaceBackupStats';

/**
 * Полный бэкап рабочего пространства: все книги + промпты агентов + пайплайны +
 * оверлей Библиотеки + сводная статистика. Секреты (ключи API) не выгружаются.
 */
export interface WorkspaceBackup extends PromptTemplatesBackup, TransferExtras {
  format: string;
  version: number;
  exportedAt: number;
  books: Book[];
  /** Вложения всех книг (обложки, иллюстрации). */
  assets?: BookAsset[];
  /**
   * Что вошло и что осознанно/фактически не вошло в копию: выключенные
   * истории и недоступные вложения. `omitted` пуст у полной копии без потерь.
   */
  manifest?: {
    books: number;
    chapters: number;
    assets: number;
    omitted: string[];
    /** Книги из индекса, которые не удалось собрать: полный бэкап неполон. */
    missingBooks?: Array<{ id: string; title: string }>;
  };
  agents: AgentsBackupPayload;
  pipelines: { pipelines: Pipeline[]; activePresetId: string };
  library: LibraryOverlay;
  stats: WorkspaceBackupStats;
}

export interface TransferResult {
  success: boolean;
  error?: string;
  /** Человекочитаемая сводка для тоста или инлайн-сообщения. */
  summary?: string;
}

/**
 * Конверт выгрузки одного оверлея Библиотеки: свои авторы, правки каталога,
 * скрытия, свои жанры и обогащение жанров. Отдельный артефакт нужен, чтобы
 * переносить Библиотеку между машинами, не гоняя полный бэкап книг.
 */
export interface LibraryOverlayBackup {
  format: string;
  version: number;
  exportedAt: number;
  library: LibraryOverlay;
}

export type ImportKind = 'book' | 'books' | 'agents' | 'workspace' | 'library' | 'unknown';

export interface ImportDetection {
  kind: ImportKind;
  /** Краткое описание содержимого — для подтверждения перед применением. */
  summary: string;
  error?: string;
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 9) + Date.now().toString(36);
}

/** Текущие шаблоны «Промпт-мастерской» — включаются в бэкап (аддитивные поля). */
function collectPromptTemplates(): PromptTemplatesBackup {
  const settings = useSettingsStore.getState();
  return {
    externalPromptTemplate: settings.externalPromptTemplate,
    briefPromptTemplate: settings.briefPromptTemplate,
    stylePromptTemplate: settings.stylePromptTemplate,
    genrePromptTemplate: settings.genrePromptTemplate,
  };
}

/**
 * Терпимо достаёт шаблоны мастерской из бэкапа. Возвращает `null`, если полей
 * нет вовсе (старый файл) — тогда настройки мастерской не трогаются.
 */
function extractPromptTemplates(value: unknown): PromptTemplatesBackup | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const payload: PromptTemplatesBackup = {};
  if ('externalPromptTemplate' in raw) payload.externalPromptTemplate = raw.externalPromptTemplate;
  if ('briefPromptTemplate' in raw) {
    payload.briefPromptTemplate = raw.briefPromptTemplate as string | null;
  }
  if ('stylePromptTemplate' in raw) {
    payload.stylePromptTemplate = raw.stylePromptTemplate as string | null;
  }
  if ('genrePromptTemplate' in raw) {
    payload.genrePromptTemplate = raw.genrePromptTemplate as string | null;
  }
  return Object.keys(payload).length > 0 ? payload : null;
}

/**
 * Ключи Web Storage, содержимое которых реально уезжает в бэкап рабочего
 * пространства (`exportWorkspaceJson` + `collectExtras`).
 *
 * Список **машинный**: `utils/__tests__/backupCompleteness.test.ts` требует,
 * чтобы у каждого ключа из `STORAGE_KEYS` было осознанное решение — попасть сюда
 * или в `NEVER_BACKUP` с причиной (новая настройка без решения = красный тест).
 */
export function collectBackupKeys(): string[] {
  return [
    // Книги: индекс + сами документы `book_<id>` (префикс ключа).
    STORAGE_KEYS.booksIndex,
    STORAGE_KEYS.bookPrefix,
    // Конфигурация работы: агенты, пайплайны, небезопасные настройки API.
    STORAGE_KEYS.agents,
    STORAGE_KEYS.settings,
    STORAGE_KEYS.pipelines,
    // Библиотека (оверлей каталога) и журнал вызовов.
    STORAGE_KEYS.library,
    STORAGE_KEYS.apiStats,
    // Предпочтения, которые переносятся вместе с рабочим пространством.
    STORAGE_KEYS.theme,
    STORAGE_KEYS.externalFavoriteChat,
    STORAGE_KEYS.workspaceOnboarded,
    // Решение о сохранности рукописи: включённость зеркала на диск и подпись
    // выбранной папки (это подпись, а не секрет — путь восстановим по новой
    // папке, а handle в IndexedDB не переезжает).
    STORAGE_KEYS.mirrorEnabled,
    STORAGE_KEYS.mirrorFolderLabel,
    // Суточная копия пространства в папке: включена ли страховка — решение о
    // сохранности данных, а не привычка экрана.
    STORAGE_KEYS.workspaceCopy,
    // Число идей продолжения меняет задание модели — это решение о книге, а не
    // привычка экрана, поэтому оно переезжает вместе с пространством.
    STORAGE_KEYS.generationPrefs,
  ];
}

/**
 * Ключи, которые **сознательно** не входят в бэкап, с причиной: она превращает
 * «забыли» в «решили». Секреты, служебные флаги миграции, кэши и предпочтения
 * устройства переезжать не должны.
 */
export const NEVER_BACKUP: Record<string, string> = {
  apiKeys: 'секрет: ключи API не покидают устройство',
  imageApiKeys: 'секрет: ключи генератора изображений не покидают устройство',
  externalFavoriteImageChat: 'последний выбранный чат для картинок — привычка устройства',
  externalImageCustomUrl: 'свой адрес генератора картинок в чате — привычка устройства',
  apiKeyToastShown: 'одноразовый флаг UI в sessionStorage',
  lastBackupAt: 'локальная бухгалтерия напоминаний о бэкапе',
  backupBaselineChapters: 'локальная бухгалтерия напоминаний о бэкапе',
  libraryViews: 'предпочтение интерфейса Библиотеки, не данные',
  libraryImportMode: 'предпочтение канала мастера импорта',
  bookImportMode: 'предпочтение канала и режима импорта книги — не данные произведения',
  bookImportDraft:
    'незавершённый разбор сторонней книги: содержал бы второй экземпляр текста и не описывает произведение (удаляется после записи книги и по TTL)',
  editorDraftPrefix:
    'черновик несохранённого текста редактора: незавершённая работа устройства с TTL 7 дней, а не данные произведения',
  modelsCache: 'кэш ответа провайдера — восстанавливается сам',
  volumeCounters: 'набор счётчиков объёма — предпочтение устройства',
  editorPrefs: 'режим редактора и панель форматирования — предпочтение устройства',
  chatCustomUrl: 'последний свой адрес встроенного чата — привычка устройства',
  chatBrowserProfiles: 'представление браузера чатов — привычка устройства, не данные книги',
  notifyPrefs: 'тумблеры уведомлений о причинах — предпочтение устройства, а не данные книги',
  contextSections: 'свёрнутые секции правой панели — привычка чтения на устройстве',
  contextSeen:
    'отметки «раздел просмотрен» для счётчиков изменений — подсказка внимания на устройстве',
  runPrefs: 'галочки прогона (пропуск ревизии) — привычка устройства, не данные книги',
  updates:
    'настройки обновления (автопроверка, время проверки, отложенная версия) относятся к устройству, не к книге',
  uiDensity: 'плотность интерфейса — свойство экрана и устройства, не данные книги',
  interfaceScale: 'масштаб интерфейса — предпочтение устройства, не данные книги',
  interfaceComplexity: 'сложность интерфейса — предпочтение устройства, не данные книги',
  workspaceSidebarCollapsed: 'свёрнутость левой панели — привычка устройства, не данные книги',
  workspacePanelWidths: 'ширины панелей — привычка устройства, не данные книги',
  syncState: 'идентификатор устройства и общие отпечатки синхронизации — бухгалтерия этого устройства',
  syncSettings: 'выбор состава синхронизации — настройка устройства; сами книги едут файлами',
  storageMeta: 'служебный флаг хранилища (первый запуск на бэкенде)',
  errorLog: 'журнал ошибок живёт в текущей вкладке',
  workspaceSession:
    'последнее место работы в вкладке (sessionStorage): сессия умирает вместе с вкладкой и не описывает книгу',
  workspaceCopyStamp:
    'локальная бухгалтерия суточной копии: отпечаток библиотеки и имя последнего файла бессмысленны на другой машине',
  mirrorFolderPath:
    'путь выбранной папки на десктопе: имеет смысл только на этой машине, на другой его не существует',
};

function collectPreferences(): TransferPreferences {
  return {
    theme: useThemeStore.getState().theme,
    externalFavoriteChat: getString(STORAGE_KEYS.externalFavoriteChat),
    workspaceOnboarded: getString(STORAGE_KEYS.workspaceOnboarded) === '1',
    mirrorEnabled: getBoolPref(STORAGE_KEYS.mirrorEnabled, true),
    mirrorFolderLabel: getString(STORAGE_KEYS.mirrorFolderLabel),
    workspaceCopy: getBoolPref(STORAGE_KEYS.workspaceCopy, true),
    ideasCount: getGenerationPrefs().ideasCount,
  };
}

/**
 * Собирает выбранные пользователем дополнительные данные (extras). Отмеченные
 * группы попадают в конверт; невыбранные — отсутствуют целиком.
 */
function collectExtras(selection: TransferExtrasSelection = {}): TransferExtras {
  const extras: TransferExtras = {};
  if (selection.settings) extras.settings = useSettingsStore.getState().exportNonSecretSettings();
  if (selection.preferences) extras.preferences = collectPreferences();
  if (selection.journal) {
    extras.journal = useApiStatsStore.getState().history.slice(0, API_HISTORY_LIMIT);
  }
  return extras;
}

/**
 * Применяет extras из конверта (если они там есть). Возвращает список
 * человекочитаемых названий применённых групп — для сводки импорта.
 */
function applyExtras(value: unknown): string[] {
  const applied: string[] = [];
  if (!value || typeof value !== 'object') return applied;
  const extras = value as TransferExtras;

  if (extras.settings && typeof extras.settings === 'object') {
    useSettingsStore.getState().importNonSecretSettings(extras.settings);
    applied.push('настройки');
  }

  const preferences = extras.preferences;
  if (preferences && typeof preferences === 'object') {
    if (isTheme(preferences.theme)) {
      useThemeStore.getState().setTheme(preferences.theme);
    }
    if (typeof preferences.externalFavoriteChat === 'string') {
      setString(STORAGE_KEYS.externalFavoriteChat, preferences.externalFavoriteChat);
    }
    if (typeof preferences.workspaceOnboarded === 'boolean') {
      setString(STORAGE_KEYS.workspaceOnboarded, preferences.workspaceOnboarded ? '1' : '0');
    }
    if (typeof preferences.mirrorEnabled === 'boolean') {
      setBoolPref(STORAGE_KEYS.mirrorEnabled, preferences.mirrorEnabled);
    }
    if (typeof preferences.mirrorFolderLabel === 'string') {
      setString(STORAGE_KEYS.mirrorFolderLabel, preferences.mirrorFolderLabel);
    }
    if (typeof preferences.workspaceCopy === 'boolean') {
      setBoolPref(STORAGE_KEYS.workspaceCopy, preferences.workspaceCopy);
    }
    if (typeof preferences.ideasCount === 'number') {
      setIdeasCount(preferences.ideasCount);
    }
    applied.push('тема и предпочтения');
  }

  if (Array.isArray(extras.journal)) {
    useApiStatsStore.getState().importJournal(extras.journal);
    applied.push('журнал вызовов');
  }

  return applied;
}

/** Копия книги для импорта: конфликт по id разрешается новой записью. */
function cloneBookAsCopy(source: Book): Book {
  // Импорт из бэкапа — это запись книги: штамп схемы ставится здесь же, чтобы
  // книга сразу была текущего формата.
  const book: Book = stampBookSchema({ ...source });
  if (getBookById(book.id)) {
    book.id = generateId();
    book.title = `${book.title} (копия)`;
  }
  book.updatedAt = Date.now();
  return book;
}

/**
 * Записать вложения из конверта, переназначив `bookId` на итоговый id книги.
 *
 * Копия книги получает новый id — без переназначения её обложка и иллюстрации
 * остались бы привязаны к несуществующей книге.
 */
function applyBackupAssets(value: unknown, idMap: Map<string, string>): number {
  let applied = 0;
  for (const asset of readBackupAssets(value)) {
    // Только книги, реально записанные этим импортом. Иначе вложение из
    // пропущенной книги приклеилось бы к чужой с тем же id.
    const targetBookId = idMap.get(asset.bookId);
    if (!targetBookId) continue;
    if (!getBookById(targetBookId)) continue;
    if (queueAsset({ ...asset, bookId: targetBookId })) applied += 1;
  }
  return applied;
}

/** Id вложений, на которые ссылаются книги: обложки и маркеры иллюстраций. */
function referencedAssetIds(books: Book[]): Set<string> {
  const ids = new Set<string>();
  for (const book of books) {
    if (book.cover?.assetId) ids.add(book.cover.assetId);
    for (const chapter of book.chapters) {
      for (const line of (chapter.content ?? '').split('\n')) {
        const marker = parseImageMarker(line);
        if (marker) ids.add(marker.assetId);
      }
    }
  }
  return ids;
}

/** Собирает JSON полного бэкапа текущего рабочего пространства. */
export async function exportWorkspaceJson(options: WorkspaceExportOptions = {}): Promise<string> {
  // Полные журналы версий: в книге из записей у главы только «хвост» цепочки.
  const metas = getBookList();
  const unreadableBooks: Array<{ id: string; title: string }> = [];
  const stored: Book[] = [];
  for (const meta of metas) {
    const book = getBookById(meta.id);
    if (book) stored.push(book);
    else unreadableBooks.push({ id: meta.id, title: meta.title || meta.id });
  }
  const books = options.histories === false ? stored : await withBookHistories(stored);
  // Вложения едут вместе с книгами: иначе восстановленный бэкап показывал бы
  // битые `assetId` вместо обложек и иллюстраций.
  const assets = await collectBookAssets(books);
  const expectedAssets = referencedAssetIds(books);
  const presentAssets = new Set(assets.map(asset => asset.id));
  const missingAssets = [...expectedAssets].filter(id => !presentAssets.has(id)).length;
  const omitted: string[] = [];
  if (options.histories === false) omitted.push('истории версий');
  if (missingAssets > 0) omitted.push(`недоступные вложения: ${missingAssets}`);
  if (unreadableBooks.length > 0) omitted.push(`нечитаемые книги: ${unreadableBooks.length}`);

  const stats = useApiStatsStore.getState();
  const backup: WorkspaceBackup = {
    format: WORKSPACE_BACKUP_FORMAT,
    version: WORKSPACE_BACKUP_VERSION,
    exportedAt: Date.now(),
    books,
    ...(assets.length > 0 ? { assets } : {}),
    agents: useAgentStore.getState().configsBySet,
    pipelines: {
      pipelines: usePipelineStore.getState().pipelines,
      activePresetId: usePipelineStore.getState().activePresetId,
    },
    library: useLibraryStore.getState().overlay,
    ...collectPromptTemplates(),
    ...collectExtras(options.extras),
    stats: buildBackupStats(stats),
    manifest: {
      books: books.length,
      chapters: books.reduce((sum, book) => sum + book.chapters.length, 0),
      assets: assets.length,
      omitted,
      ...(unreadableBooks.length > 0 ? { missingBooks: unreadableBooks } : {}),
    },
  };

  // Ручная выгрузка остаётся читаемой (null, 2); компактный вид — только для
  // автоматической суточной копии, где размер и время записи важнее отступов.
  return options.compact ? JSON.stringify(backup) : JSON.stringify(backup, null, 2);
}

/**
 * Собирает JSON-бэкап одной книги: конверт `<slug>-book`. Дополнительные
 * данные (extras) аддитивны — по умолчанию их нет, как в прежних версиях.
 */
export function exportBookBackupJson(
  book: Book,
  options: {
    extras?: TransferExtrasSelection;
    assets?: BookAsset[];
    /** Компактный JSON для зеркала: ручной бэкап остаётся читаемым. */
    compact?: boolean;
  } = {}
): string {
  const backup: BookBackup = {
    format: BOOK_BACKUP_FORMAT,
    version: BOOK_BACKUP_VERSION,
    exportedAt: Date.now(),
    book,
    ...(options.assets && options.assets.length > 0 ? { assets: options.assets } : {}),
    ...collectExtras(options.extras),
  };
  return JSON.stringify(backup, null, options.compact ? undefined : 2);
}

/** Вложения книг для бэкапа: обложки и иллюстрации из ленивого store. */
export async function collectBookAssets(books: Book[]): Promise<BookAsset[]> {
  const assets: BookAsset[] = [];
  for (const book of books) assets.push(...(await listAssets(book.id)));
  return assets;
}

/**
 * Собирает JSON-бэкап набора книг в конверте `<slug>-books` — единый файл
 * при выгрузке нескольких книг. Extras уровня пространства аддитивны.
 */
export function exportBooksJson(
  books: Book[],
  options: { extras?: TransferExtrasSelection; assets?: BookAsset[] } = {}
): string {
  const backup: BooksBackup = {
    format: BOOKS_BACKUP_FORMAT,
    version: BOOKS_BACKUP_VERSION,
    exportedAt: Date.now(),
    books,
    ...(options.assets && options.assets.length > 0 ? { assets: options.assets } : {}),
    ...collectExtras(options.extras),
  };
  return JSON.stringify(backup, null, 2);
}

/** Собирает JSON-бэкап промптов и настроек агентов в том же конверте. */
export function exportAgentsBackupJson(): string {
  const backup: AgentsBackup = {
    format: AGENTS_BACKUP_FORMAT,
    version: AGENTS_BACKUP_VERSION,
    exportedAt: Date.now(),
    agents: useAgentStore.getState().configsBySet,
    ...collectPromptTemplates(),
  };
  return JSON.stringify(backup, null, 2);
}

/**
 * Импорт агентов из бэкапа: новый файл несёт наборы, старый — плоский список.
 * Старый бэкап читается как базовый набор (иначе правки промптов «исчезли» бы).
 */
function importAgentsPayload(payload: unknown): { success: boolean; error?: string } {
  const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  if (!record) return { success: false, error: 'В файле нет блока агентов' };

  const looksLikeSets =
    record.base !== null && typeof record.base === 'object' && !Array.isArray(record.base);
  if (!looksLikeSets) {
    // Старый (v1) бэкап: плоский список агентов = базовый набор.
    return useAgentStore.getState().importConfigsFromJson(JSON.stringify(record), 'base');
  }

  let success = true;
  let error: string | undefined;
  for (const setId of PROMPT_SET_IDS) {
    const set = record[normalizePromptSetId(setId)];
    if (!set || typeof set !== 'object') continue;
    const result = useAgentStore.getState().importConfigsFromJson(JSON.stringify(set), setId);
    if (!result.success) {
      success = false;
      error = result.error;
    }
  }
  return { success, error };
}

/** Сколько агентов в блоке бэкапа — плоском или по наборам. */
function countAgentsPayload(payload: AgentsBackupPayload): number {
  const record = payload as Record<string, unknown>;
  const isSetMap =
    (record.base && typeof record.base === 'object') ||
    (record.collection && typeof record.collection === 'object');
  if (!isSetMap) {
    return Object.keys(payload).filter(key => key !== '__meta').length;
  }
  let count = 0;
  for (const setId of PROMPT_SET_IDS) {
    const set = record[setId];
    if (set && typeof set === 'object') {
      count += Object.keys(set as Record<string, unknown>).filter(key => key !== '__meta').length;
    }
  }
  return count;
}

/** Применяет полный бэкап рабочего пространства. Книги-дубли добавляются копиями. */
export function importWorkspaceJson(jsonStr: string): TransferResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { success: false, error: 'Не удалось разобрать JSON' };
  }
  if (!isWorkspaceBackup(parsed)) {
    return { success: false, error: 'Файл не похож на полный бэкап рабочего пространства' };
  }
  const backup = parsed;

  // Книги: конфликт по id разрешаем копией, как и в одиночном импорте книги.
  // Записываем их ДО остальных данных: если хоть одна книга не легла, бэкап не
  // считается применённым, а уже записанные копии убираем — настройки, агенты
  // и Библиотека в этом случае не трогаются вовсе.
  let importedBooks = 0;
  const idMap = new Map<string, string>();
  const createdIds: string[] = [];
  const failures: string[] = [];
  for (const source of backup.books) {
    if (!source || typeof source.id !== 'string' || typeof source.title !== 'string') {
      failures.push('в файле есть книга без id или названия');
      continue;
    }
    if (!hasValidChapters(source.chapters)) {
      failures.push(`«${source.title}»: глав нет или они повреждены`);
      continue;
    }
    const book = cloneBookAsCopy(source);
    const saved = saveBookToStorage(book);
    if (!saved.success) {
      failures.push(`«${book.title}»: ${saved.error ?? 'не удалось записать'}`);
      continue;
    }
    createdIds.push(book.id);
    idMap.set(source.id, book.id);
    importedBooks += 1;
  }
  if (failures.length > 0) {
    for (const id of createdIds) deleteBookFromStorage(id);
    useBookStore.getState().refreshBookList();
    return {
      success: false,
      error: `Полный бэкап не применён: ${failures.join('; ')}. Остальные данные не изменены.`,
    };
  }
  applyBackupAssets(backup.assets, idMap);

  // Файл агентов может быть битым — сообщаем об этом в сводке, а не
  // притворяемся, что все промпты переехали. Книги уже записаны, откатывать
  // их из-за битого блока агентов было бы хуже.
  const agentsResult = importAgentsPayload(backup.agents);

  // Пайплайны: берём только валидные пресеты, активный приводим к существующему.
  const pipelines = backup.pipelines.pipelines.filter(
    pipeline => pipeline && typeof pipeline.id === 'string' && Array.isArray(pipeline.stages)
  );
  if (pipelines.length > 0) {
    const ids = new Set(pipelines.map(pipeline => pipeline.id));
    const activePresetId = ids.has(backup.pipelines.activePresetId)
      ? backup.pipelines.activePresetId
      : DEFAULT_PIPELINE_ID;
    usePipelineStore.setState({ pipelines, activePresetId });
  }

  if (backup.library && typeof backup.library === 'object') {
    // Через `applyOverlay`: замена оверлея попадает в историю отмены Библиотеки.
    useLibraryStore.getState().applyOverlay(sanitizeOverlay(backup.library));
  }

  applyBackupStats(backup.stats);

  // Шаблоны «Промпт-мастерской»: аддитивные поля — старые бэкапы их не имеют.
  const templates = extractPromptTemplates(backup);
  if (templates) useSettingsStore.getState().importExternalPromptTemplates(templates);

  // Extras (настройки/тема/журнал) — тоже аддитивны и опциональны.
  const appliedExtras = applyExtras(backup);

  useBookStore.getState().refreshBookList();

  const parts: string[] = [];
  if (importedBooks > 0) parts.push(countLabel(importedBooks, ['книга', 'книги', 'книг']));
  if (agentsResult.success) {
    parts.push('агенты');
  } else {
    parts.push(
      `агенты не импортированы${agentsResult.error ? `: ${agentsResult.error}` : ''}`
    );
  }
  if (pipelines.length > 0)
    parts.push(countLabel(pipelines.length, ['пайплайн', 'пайплайна', 'пайплайнов']));
  parts.push('библиотека и статистика');
  parts.push(...appliedExtras);

  return { success: true, summary: parts.join(', ') };
}

/* ------------------------------------------------------------------ */
/* Импорт набора книг: стратегия при совпадениях с библиотекой          */
/* ------------------------------------------------------------------ */

/**
 * Стратегия при совпадении с уже существующей книгой.
 *
 * `copy` — прежнее поведение (новый `id`, ничего не затирается), поэтому оно и
 * по умолчанию; `update` — осознанно разрушающая операция: книга с тем же `id`
 * перезаписывается данными из файла.
 */
export type BooksImportCollisionStrategy = 'copy' | 'update';

interface BooksImportOptions {
  onCollision?: BooksImportCollisionStrategy;
}

/** Книга из файла для стратегии «обновить»: тот же `id`, свежая схема и дата. */
function bookForUpdate(source: Book): Book {
  const book: Book = stampBookSchema({ ...source });
  book.updatedAt = Date.now();
  return book;
}

/**
 * Импортирует набор книг из конверта `<slug>-books`. По умолчанию книги
 * добавляются копиями — существующие не затираются; библиотека/пайплайны/
 * статистика не трогаются. С `onCollision: 'update'` книга с тем же `id`
 * перезаписывается из файла. Опциональные extras (настройки/тема/журнал)
 * применяются, если есть.
 */
export function importBooksJson(jsonStr: string, options: BooksImportOptions = {}): TransferResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { success: false, error: 'Не удалось разобрать JSON' };
  }
  if (!isBooksBackup(parsed)) {
    return { success: false, error: 'Файл не похож на резервную копию книг' };
  }
  const backup = parsed;
  const update = options.onCollision === 'update';
  const existing = getBookList();
  const existingIds = new Set(existing.map(meta => meta.id));
  // «Обновить» обязано заменять книгу и при совпадении по названию с другим id:
  // иначе сохранение под входящим id создавало бы второй экземпляр.
  const existingByTitle = new Map<string, string[]>();
  for (const meta of existing) {
    const key = canonicalBookTitle(meta.title || '');
    const ids = existingByTitle.get(key) ?? [];
    ids.push(meta.id);
    existingByTitle.set(key, ids);
  }

  let importedBooks = 0;
  let updatedBooks = 0;
  const failures: string[] = [];
  /** исходный id из файла → id, под которым книга записана. */
  const idMap = new Map<string, string>();
  for (const source of backup.books) {
    if (
      !source ||
      typeof source.id !== 'string' ||
      typeof source.title !== 'string' ||
      !hasValidChapters(source.chapters)
    ) {
      failures.push('книга без id, названия или глав');
      continue;
    }
    const sameId = existingIds.has(source.id);
    const titleKey = canonicalBookTitle(source.title);
    const titleIds = sameId ? [] : (existingByTitle.get(titleKey) ?? []);
    const titleId = titleIds.length === 1 ? titleIds[0] : undefined;
    if (update && titleIds.length > 1) {
      failures.push(
        `«${source.title}»: в библиотеке несколько книг с таким названием — обновление неоднозначно`
      );
      continue;
    }
    if (update && (sameId || titleId)) {
      // Перезаписываем существующую запись: id остаётся её, содержимое — из файла.
      const targetId = sameId ? source.id : titleId!;
      const saved = saveBookToStorage(bookForUpdate({ ...source, id: targetId }));
      if (!saved.success) {
        failures.push(`«${source.title}»: ${saved.error ?? 'не удалось записать'}`);
        continue;
      }
      updatedBooks += 1;
      idMap.set(source.id, targetId);
      existingByTitle.set(titleKey, [targetId]);
      existingIds.add(targetId);
    } else {
      const book = cloneBookAsCopy(source);
      const saved = saveBookToStorage(book);
      if (!saved.success) {
        failures.push(`«${source.title}»: ${saved.error ?? 'не удалось записать'}`);
        continue;
      }
      idMap.set(source.id, book.id);
      existingIds.add(book.id);
      importedBooks += 1;
    }
  }

  applyBackupAssets(backup.assets, idMap);
  const appliedExtras = applyExtras(backup);
  useBookStore.getState().refreshBookList();

  const total = importedBooks + updatedBooks;
  const parts: string[] = [];
  if (importedBooks > 0) parts.push(countLabel(importedBooks, ['книга', 'книги', 'книг']));
  if (updatedBooks > 0) {
    parts.push(`обновлено ${countLabel(updatedBooks, ['книга', 'книги', 'книг'])}`);
  }
  if (parts.length === 0) parts.push(countLabel(0, ['книга', 'книги', 'книг']));
  parts.push(...appliedExtras);
  if (failures.length > 0) parts.push(`ошибки: ${failures.join('; ')}`);

  if (total === 0 && failures.length > 0) {
    return {
      success: false,
      error: `Книги не импортированы: ${failures.join('; ')}`,
      summary: parts.join(', '),
    };
  }
  return { success: true, summary: parts.join(', ') };
}

/**
 * Импортирует одиночную книгу (JSON) в хранилище. Принимает и конверт выгрузки
 * (`BOOK_BACKUP_FORMAT`), и «сырой» JSON книги — файлы старых версий.
 */
export function importBookJson(jsonStr: string): TransferResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { success: false, error: 'Не удалось разобрать JSON' };
  }
  const book = readBookBackup(parsed);
  if (!book) {
    return { success: false, error: 'Файл не похож на резервную копию книги' };
  }
  const result = useBookStore.getState().importBookFromJson(JSON.stringify(book));
  if (!result.success) return { success: false, error: result.error };

  // Вложения: у копии книги новый id — переназначаем, иначе картинки «повиснут».
  const idMap = new Map<string, string>();
  if (result.book) idMap.set(book.id, result.book.id);
  applyBackupAssets((parsed as { assets?: unknown }).assets, idMap);

  // Extras (настройки/тема/журнал) — аддитивны, старые конверты их не имеют.
  const appliedExtras = applyExtras(parsed);
  return { success: true, summary: ['Книга импортирована', ...appliedExtras].join(', ') };
}

/**
 * Импортирует промпты/настройки агентов (JSON). Принимает и конверт выгрузки
 * (`AGENTS_BACKUP_FORMAT`), и «сырой» JSON прошлых экспортов.
 */
export function importAgentsJson(jsonStr: string): TransferResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { success: false, error: 'Не удалось разобрать JSON' };
  }
  const agents = readAgentsBackup(parsed);
  if (!agents) {
    return { success: false, error: 'Файл не похож на промпты агентов' };
  }
  const result = importAgentsPayload(agents);
  if (!result.success) return { success: false, error: result.error };

  // Шаблоны мастерской (аддитивное поле конверта) — старое читается как раньше.
  const templates = extractPromptTemplates(parsed);
  if (templates) useSettingsStore.getState().importExternalPromptTemplates(templates);

  return { success: true, summary: 'Промпты агентов импортированы' };
}

/** Определяет тип JSON для импорта и готовит сводку для подтверждения. */
export function detectImport(jsonStr: string): ImportDetection {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return { kind: 'unknown', summary: '', error: 'Не удалось разобрать JSON' };
  }

  if (isWorkspaceBackup(parsed)) {
    const backup = parsed;
    return {
      kind: 'workspace',
      summary: `Полный бэкап: ${countLabel(backup.books.length, [
        'книга',
        'книги',
        'книг',
      ])}, пайплайнов — ${backup.pipelines.pipelines.length}, агентов — ${countAgentsPayload(
        backup.agents
      )}`,
    };
  }

  const books = readBooksBackup(parsed);
  if (books) {
    const backup = parsed as BooksBackup;
    return {
      kind: 'books',
      summary: `Набор книг: ${countLabel(books.length, ['книга', 'книги', 'книг'])} · ${backup.format} v${backup.version}`,
    };
  }

  const book = readBookBackup(parsed);
  if (book) {
    const format = isBookBackup(parsed) ? ` · ${parsed.format} v${parsed.version}` : '';
    return {
      kind: 'book',
      summary: `Книга «${book.title}»: ${countLabel(book.chapters.length, [
        'глава',
        'главы',
        'глав',
      ])}${format}`,
    };
  }

  const agents = readAgentsBackup(parsed);
  if (agents) {
    const count = countAgentsPayload(agents);
    const format = isAgentsBackup(parsed) ? ` · ${parsed.format} v${parsed.version}` : '';
    return { kind: 'agents', summary: `Промпты агентов — ${count}${format}` };
  }

  const overlay = readLibraryOverlayJson(parsed);
  if (overlay) {
    const format = isLibraryOverlayBackup(parsed) ? ` · ${parsed.format} v${parsed.version}` : '';
    return {
      kind: 'library',
      summary: `Библиотека: своих манер — ${overlay.stylePresets.length}, своих жанров — ${overlay.customGenres.length}${format}`,
    };
  }

  return {
    kind: 'unknown',
    summary: '',
    error:
      'Не удалось определить тип файла: ожидается книга, набор книг, промпты агентов, Библиотека или полный бэкап.',
  };
}
