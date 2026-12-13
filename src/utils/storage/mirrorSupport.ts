import { reportError } from '../errorReporter';
import type { MirrorDirHandle } from './mirrorTypes';

/**
 * Детекторы возможностей зеркала рукописи.
 *
 * Зеркало гибридное, и это не компромисс, а два разных обещания:
 *  - **OPFS** (`navigator.storage.getDirectory`) есть в Chrome, Safari и Firefox.
 *    Это настоящая защита от «очистил кэш браузера — потерял рукопись», но файл
 *    не видно в файловом менеджере.
 *  - **Папка пользователя** (`window.showDirectoryPicker`) есть только в
 *    Chromium. Это бонус: файл лежит там, куда автор его положил.
 *
 * Поэтому текст статуса обязан говорить правду: где папки нет, там честно
 * «папка недоступна в этом браузере», а не молчаливое отсутствие кнопки.
 */

/** Семейство браузера — только для честного текста в интерфейсе. */
type BrowserFamily = 'chromium' | 'firefox' | 'safari' | 'unknown';

export interface MirrorSupport {
  /** Доступен ли OPFS — зеркало работает даже без выбранной папки. */
  opfs: boolean;
  /**
   * Доступен ли выбор папки (`showDirectoryPicker`). Канал один: десктопной
   * сборки с системным диалогом Rust больше нет.
   *
   * Папку нельзя выбрать по трём причинам, и все три честно называются в
   * подписи: в браузере без `showDirectoryPicker` (Firefox, Safari), на
   * небезопасном адресе (не https и не localhost) и внутри встроенного окна без
   * жеста. Отдельного признака для последних двух нет — там просто нет API.
   */
  directoryPicker: boolean;
  browser: BrowserFamily;
}

/** Окружение, в котором проверяются возможности (в тестах — подставное). */
interface MirrorScope {
  navigator?: { storage?: { getDirectory?: unknown }; userAgent?: string };
  showDirectoryPicker?: unknown;
  /** Защищённый адрес (https или localhost): без него выбора папки нет. */
  isSecureContext?: boolean;
  indexedDB?: unknown;
  /** Окна: `top !== self` значит «приложение живёт во встроенном окне». */
  top?: unknown;
  self?: unknown;
}

/**
 * Факты окружения: ответ на вопрос «почему папка не выбирается?».
 *
 * Это не отладочная печать, а тот же ответ, что даёт строка состояния, — только
 * полный. Без него причину приходилось выяснять консолью: «нет API» и «диалог не
 * показался» выглядели одинаково.
 */
export interface MirrorEnvFacts {
  browser: BrowserFamily;
  /** Адрес защищён (`https`/`localhost`) — обязательное условие `showDirectoryPicker`. */
  secureContext: boolean;
  /** Приложение внутри `<iframe>`/встроенного окна — диалог папки там не открывается. */
  embedded: boolean;
  directoryPicker: boolean;
  /** Есть ли где запомнить handle папки между перезагрузками. */
  indexedDb: boolean;
  opfs: boolean;
}

/** Встроенное окно: `top` и `self` — разные окна. */
function isEmbeddedFrame(scope: MirrorScope): boolean {
  try {
    return scope.top !== undefined && scope.self !== undefined && scope.top !== scope.self;
  } catch {
    // Доступ к `top` может быть запрещён политикой — это и есть встроенное окно.
    return true;
  }
}

/** Есть ли IndexedDB в переданном окружении (глобал не читаем: тест даёт своё). */
function hasIndexedDb(scope: MirrorScope): boolean {
  return typeof scope.indexedDB !== 'undefined' && scope.indexedDB !== null;
}

/** Полный набор фактов окружения — одинаковый для плашки и для журнала. */
export function readMirrorEnv(scope: MirrorScope = runtimeScope()): MirrorEnvFacts {
  const support = detectMirrorSupport(scope);
  return {
    browser: support.browser,
    secureContext: scope.isSecureContext === true,
    embedded: isEmbeddedFrame(scope),
    directoryPicker: support.directoryPicker,
    indexedDb: hasIndexedDb(scope),
    opfs: support.opfs,
  };
}

/**
 * Определение семейства по `userAgent`. Порядок проверок важен: Chrome на iOS
 * представляется Safari-подобной строкой (`CriOS/… Mobile Safari`), но движок
 * там Chromium — без этой ветки подпись врала бы «Safari», а советы по папке
 * уводили бы не туда. Поэтому сначала смотрим Chromium-маркеры.
 */
export function browserFamily(userAgent: string | undefined): BrowserFamily {
  const ua = (userAgent || '').toLowerCase();
  if (!ua) return 'unknown';
  if (ua.includes('firefox') || ua.includes('fxios')) return 'firefox';
  if (
    ua.includes('edg/') ||
    ua.includes('chrome') ||
    ua.includes('chromium') ||
    ua.includes('crios')
  ) {
    return 'chromium';
  }
  if (ua.includes('safari')) return 'safari';
  return 'unknown';
}

function runtimeScope(): MirrorScope {
  if (typeof window === 'undefined') return {};
  return window as unknown as MirrorScope;
}

/** Возможности зеркала в текущем окружении. */
export function detectMirrorSupport(scope: MirrorScope = runtimeScope()): MirrorSupport {
  const opfs = typeof scope.navigator?.storage?.getDirectory === 'function';
  const directoryPicker = typeof scope.showDirectoryPicker === 'function';
  return {
    opfs,
    directoryPicker,
    browser: browserFamily(scope.navigator?.userAgent),
  };
}

/** Доступно ли зеркало в OPFS (оно и есть основная защита рукописи). */
export function isOpfsAvailable(): boolean {
  return detectMirrorSupport().opfs;
}

interface StorageManagerScope {
  getDirectory?: () => Promise<MirrorDirHandle>;
}

/**
 * Корень OPFS. Промис: браузер отдаёт `FileSystemDirectoryHandle` асинхронно, а
 * в приватном режиме может отказать — тогда зеркало честно недоступно.
 */
export async function readOpfsRoot(): Promise<MirrorDirHandle | null> {
  if (typeof navigator === 'undefined') return null;
  const manager = (navigator as unknown as { storage?: StorageManagerScope }).storage;
  if (typeof manager?.getDirectory !== 'function') return null;
  try {
    return await manager.getDirectory();
  } catch (error) {
    reportError(error, 'storage:mirror-opfs', { silent: true });
    return null;
  }
}

/**
 * Корень зеркала в OPFS. Лежит в «песочнице» браузера: имя видит только
 * приложение, но файл переживает очистку кэша страницы.
 */
export const MIRROR_ROOT = 'orichalc-logos';

/** Подкаталог кольцевых копий внутри зеркала. */
export const MIRROR_BACKUPS_DIR = 'backups';

/** Подпапка в папке автора: `Орихалк Логос/<файл>.json`. */
export const MIRROR_FOLDER_ROOT = 'Орихалк Логос';

/** Документ книги внутри каталога книги. */
export const MIRROR_BOOK_FILE = 'book.json';

/** Шапка книги рядом с документом (id, название, объём). */
export const MIRROR_META_FILE = 'meta.json';

/** Символы, запрещённые в именах файлов Windows/macOS/Linux. */
const FORBIDDEN_FILE_CHARS = new Set(['\\', '/', ':', '*', '?', '"', '<', '>', '|']);

/**
 * Замена запрещённому символу имени файла.
 *
 * Управляющие символы (`0x00–0x1f`) проверяем по code point, как
 * `hasControlChar` в `server/providers/security.ts`: регулярка с этим
 * диапазоном попадает под `no-control-regex`, а результат тот же.
 */
function sanitizeChar(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  return FORBIDDEN_FILE_CHARS.has(char) || code <= 0x1f ? ' ' : char;
}

/**
 * Безопасный сегмент имени файла из названия книги.
 *
 * Заодно схлопываем пробелы и обрезаем длину: название на 300 символов не
 * должно упираться в лимит пути — файл обязан появиться.
 */
export function sanitizeFileSegment(raw: string, maxLength = 80): string {
  const cleaned = Array.from(raw || '', sanitizeChar)
    .join('')
    .replace(/[\s.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, maxLength).trim();
}
