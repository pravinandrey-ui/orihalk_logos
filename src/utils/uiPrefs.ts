import { BRAND } from './brand';
import { getString, setString } from './localStore';
import { STORAGE_KEYS } from './storageKeys';
import type { LibraryImportChannel } from '../types/libraryImport';
import type { ImportAnalysisMode, ImportChannel } from '../types/bookImport';
import type { StageMode } from '../types/pipeline';

/**
 * Мелкие пользовательские настройки интерфейса, которые живут в localStorage:
 * не влияют на данные книги, поэтому не попадают ни в стор, ни в документ книги.
 * Все обращения идут через безопасный `localStore` — при недоступном хранилище
 * просто возвращается значение по умолчанию.
 */

/** Булева настройка по ключу. Отсутствие ключа или недоступное хранилище → `defaultValue`. */
export function getBoolPref(key: string, defaultValue = false): boolean {
  const raw = getString(key);
  if (raw === null) return defaultValue;
  return raw === '1';
}

export function setBoolPref(key: string, value: boolean): void {
  setString(key, value ? '1' : '0');
}

// ── Свёрнутые секции правой панели ──────────────────────────────────────────

/**
 * Состояние сворачивания секций правой панели — одна JSON-запись
 * `{ [sectionId]: collapsed }` на устройство.
 *
 * Ключ один, а не «id секции × книга × глава»: свёрнутость — привычка чтения, а
 * не свойство главы. По умолчанию запись пуста — панель раскрыта целиком, пока
 * пользователь сам не свернёт секцию. Битое значение или недоступное хранилище —
 * `{}`: предпочтение не должно ломать панель.
 */
export function getCollapsedSections(): Record<string, boolean> {
  const raw = getString(STORAGE_KEYS.contextSections);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const collapsed: Record<string, boolean> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean') collapsed[id] = value;
    }
    return collapsed;
  } catch {
    return {};
  }
}

/** Запомнить свёрнутость одной секции правой панели, не теряя остальные. */
export function setSectionCollapsed(sectionId: string, collapsed: boolean): void {
  const next = { ...getCollapsedSections(), [sectionId]: collapsed };
  setString(STORAGE_KEYS.contextSections, JSON.stringify(next));
}

/**
 * Последний выбранный канал мастера импорта Библиотеки. `null` — пользователь ещё
 * не выбирал: тогда канал решает `resolveImportChannel` (API при наличии ключа).
 */
export function getLibraryImportChannel(): LibraryImportChannel | null {
  const raw = getString(STORAGE_KEYS.libraryImportMode);
  return raw === 'api' || raw === 'external' ? raw : null;
}

/** Запомнить выбор канала, чтобы «API» не сбрасывался на «внешний чат». */
export function setLibraryImportChannel(channel: LibraryImportChannel): void {
  setString(STORAGE_KEYS.libraryImportMode, channel);
}

/** Последний свой https-адрес встроенного чата; `null` — своего адреса не было. */
export function getLastCustomChatUrl(): string | null {
  return getString(STORAGE_KEYS.chatCustomUrl);
}

export function setLastCustomChatUrl(url: string): void {
  setString(STORAGE_KEYS.chatCustomUrl, url);
}

/** Предпочтения мастера импорта сторонней книги: канал и глубина анализа. */
interface BookImportPrefs {
  /** `null` — пользователь ещё не выбирал: канал решает `resolveBookImportChannel`. */
  channel: ImportChannel | null;
  mode: ImportAnalysisMode;
}

const DEFAULT_BOOK_IMPORT_PREFS: BookImportPrefs = { channel: null, mode: 'fast' };

/**
 * Предпочтения импорта книги из одной записи JSON. Битое значение или
 * недоступное хранилище — дефолт: мастер не должен падать из-за предпочтений.
 */
export function getBookImportPrefs(): BookImportPrefs {
  const raw = getString(STORAGE_KEYS.bookImportMode);
  if (!raw) return { ...DEFAULT_BOOK_IMPORT_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<BookImportPrefs> | null;
    const channel =
      parsed?.channel === 'api' || parsed?.channel === 'external' || parsed?.channel === 'heuristic'
        ? parsed.channel
        : null;
    return { channel, mode: parsed?.mode === 'full' ? 'full' : 'fast' };
  } catch {
    return { ...DEFAULT_BOOK_IMPORT_PREFS };
  }
}

/** Запомнить предпочтение импорта книги (канал, режим). */
export function setBookImportPrefs(patch: Partial<BookImportPrefs>): void {
  const next = { ...getBookImportPrefs(), ...patch };
  setString(STORAGE_KEYS.bookImportMode, JSON.stringify(next));
}

/** Выбор канала этапа, запомненный для книги («Больше не спрашивать»). */
type StageChannelChoice = 'api' | 'external';

/**
 * Память выбора канала. Привязана к режиму этапа: пользователь мог выбрать
 * «в API, больше не спрашивать» при одном режиме, а потом переключить этап в
 * «Внешний чат» — тогда память больше не действует.
 */
interface StageChannelMemory {
  choice: StageChannelChoice;
  /**
   * Режим этапа на момент выбора. `undefined` — легаси-запись без привязки:
   * память считается недействительной, и канал спрашивается заново.
   */
  mode?: StageMode;
}

/**
 * Ключ памяти выбора канала этапа: пара «книга + этап». Память живёт в uiPrefs,
 * а не в книге: это интерфейсное решение пользователя, а не данные произведения.
 */
function stageChannelChoiceKey(bookId: string, stageId: string): string {
  return `${BRAND.namespace}stage-channel:${bookId}:${stageId}`;
}

/**
 * Запомненный канал этапа или `null`, если пользователя ещё нужно спросить.
 * Значение хранится как JSON `{ choice, mode }`; строка `'api'` / `'external'` —
 * легаси-запись **без привязки к режиму**: главный CTA её не применяет
 * (`sameMode` в `useWriterRun` требует `mode === proseMode`), поэтому старая
 * книга один раз спросит канал заново вместо молчаливого ухода в API.
 */
export function getStageChannelChoice(
  bookId: string,
  stageId: string
): StageChannelMemory | null {
  const raw = getString(stageChannelChoiceKey(bookId, stageId));
  if (raw === null) return null;
  if (raw === 'api' || raw === 'external') return { choice: raw };
  try {
    const parsed = JSON.parse(raw) as Partial<StageChannelMemory> | null;
    const choice = parsed?.choice;
    if (choice !== 'api' && choice !== 'external') return null;
    const mode = parsed?.mode;
    const validMode = mode === 'api' || mode === 'external' || mode === 'auto' ? mode : undefined;
    return { choice, mode: validMode };
  } catch {
    return null;
  }
}

export function setStageChannelChoice(
  bookId: string,
  stageId: string,
  choice: StageChannelChoice,
  mode?: StageMode
): void {
  setString(stageChannelChoiceKey(bookId, stageId), JSON.stringify({ choice, mode }));
}

// ── Настройки прогона (привычки устройства) ─────────────────────────────────

/**
 * «Пропускать ревизию, если замечаний нет» — галочка диалога «Непрерывная
 * генерация», по умолчанию выключена и запоминается на устройстве.
 *
 * Пропуск ревизии экономит токены, то есть это решение автора о расходе, а не
 * свойство книги: в документ произведения оно не пишется. Правило пропуска
 * живёт в `hooks/continuousRevisionSkip.ts`.
 */
export function getSkipRevisionWhenClean(): boolean {
  return getRunPrefs().skipRevisionWhenClean;
}

/** Запомнить галочку «пропускать ревизию», не теряя остальные настройки прогона. */
export function setSkipRevisionWhenClean(value: boolean): void {
  setRunPref('skipRevisionWhenClean', value);
}

/**
 * Настройки прогона одним объектом: «пропускать чистую ревизию», уведомления в
 * фоне, тишина, порог напоминания и жёсткий лимит — всё в токенах.
 *
 * Ключ `runPrefs` уже существовал; новые поля — только JSON-свойства, поэтому
 * миграций и бэкапов не нужно: отсутствие поля и есть дефолт. Это привычки
 * устройства, а не свойства книги. Старое поле `costWarnUsd` в сохранённом JSON
 * не читается: денег в приложении больше нет.
 */
interface RunPrefs {
  skipRevisionWhenClean: boolean;
  /** Тумблер «Уведомлять, когда вкладка в фоне». По умолчанию выключен. */
  notifyWhenHidden: boolean;
  /** Момент окончания «Тишины 30 мин» (`Date.now()`), `null` — тишины нет. */
  muteUntil: number | null;
  /** Мягкий порог напоминания о расходе за прогон, токены. */
  warnTokens: number;
  /** Жёсткий лимит прогона, токены; `null` — без лимита. */
  stopTokens: number | null;
}

/** Мягкий порог напоминания по умолчанию: полмиллиона токенов за прогон. */
export const DEFAULT_WARN_TOKENS = 500_000;

const DEFAULT_RUN_PREFS: RunPrefs = {
  skipRevisionWhenClean: false,
  notifyWhenHidden: false,
  muteUntil: null,
  warnTokens: DEFAULT_WARN_TOKENS,
  stopTokens: null,
};

function readRunPrefsRaw(): Record<string, unknown> {
  const raw = getString(STORAGE_KEYS.runPrefs);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Настройки прогона из хранилища. Битое значение — дефолт, а не падение.
 * `warnTokens` — только положительное число; `stopTokens` — положительное число
 * или `null` («без лимита»), всё остальное читается как «лимита нет».
 */
export function getRunPrefs(): RunPrefs {
  const raw = readRunPrefsRaw();
  const warnTokens =
    typeof raw.warnTokens === 'number' && Number.isFinite(raw.warnTokens) && raw.warnTokens > 0
      ? Math.round(raw.warnTokens)
      : DEFAULT_RUN_PREFS.warnTokens;
  const stopTokens =
    typeof raw.stopTokens === 'number' && Number.isFinite(raw.stopTokens) && raw.stopTokens > 0
      ? Math.round(raw.stopTokens)
      : null;
  return {
    skipRevisionWhenClean: raw.skipRevisionWhenClean === true,
    notifyWhenHidden: raw.notifyWhenHidden === true,
    muteUntil: typeof raw.muteUntil === 'number' && raw.muteUntil > 0 ? raw.muteUntil : null,
    warnTokens,
    stopTokens,
  };
}

/** Записать одно поле настроек прогона, не теряя остальные. */
export function setRunPref<K extends keyof RunPrefs>(key: K, value: RunPrefs[K]): void {
  setString(STORAGE_KEYS.runPrefs, JSON.stringify({ ...readRunPrefsRaw(), [key]: value }));
}

// ── Настройки редактора (Настройки → Интерфейс) ─────────────────────────────

/** Режим показа текста: настоящие стили (WYSIWYG) или видимая разметка. */
export type EditorPaneMode = 'rich' | 'markup';

/**
 * Показ нижней строки редактора (счётчик объёма + время чтения).
 * `auto` — на телефоне строки нет, на полной плотности есть.
 */
export type MetaRowPref = 'auto' | 'always' | 'hidden';

const META_ROW_PREFS: readonly MetaRowPref[] = ['auto', 'always', 'hidden'];

/**
 * Настройки редактора. Панель форматирования одна — вертикальный рейл `#`
 * слева, поэтому положения в предпочтениях больше нет: легаси-поле
 * `railPosition` в старой записи просто игнорируется при чтении.
 */
export type EditorTextAlign = 'left' | 'justify';

export interface EditorPrefs {
  mode: EditorPaneMode;
  /** Выравнивание прозы: по ширине (по умолчанию) или слева. */
  textAlign: EditorTextAlign;
  /**
   * Автор явно менял выравнивание. Старые записи без флага читаются как
   * `justify`: левый край был дефолтом прошлой итерации, а не выбором.
   */
  textAlignExplicit: boolean;
  railCollapsed: boolean;
  /** Нижняя строка «слова / время чтения». */
  metaRow: MetaRowPref;
  /** Собирать название, итог и идеи главы отдельным микро-запросом после прозы. */
  metaAfterProse: boolean;
}

/** По умолчанию — WYSIWYG, свёрнутый рейл `#` и строка объёма только на полной плотности. */
const DEFAULT_EDITOR_PREFS: EditorPrefs = {
  mode: 'rich',
  textAlign: 'justify',
  textAlignExplicit: true,
  railCollapsed: true,
  metaRow: 'auto',
  metaAfterProse: true,
};

type EditorPrefsListener = (prefs: EditorPrefs) => void;
const editorPrefsListeners = new Set<EditorPrefsListener>();

/**
 * Настройки редактора из хранилища. Битое значение или недоступное хранилище —
 * дефолт: редактор не должен падать из-за испорченной записи предпочтений.
 */
export function getEditorPrefs(): EditorPrefs {
  const raw = getString(STORAGE_KEYS.editorPrefs);
  if (!raw) return { ...DEFAULT_EDITOR_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<EditorPrefs> | null;
    // Старая запись без новых полей читается как дефолт: миграции не нужны,
    // отсутствие ключа и есть «Авто».
    const metaRow = META_ROW_PREFS.includes(parsed?.metaRow as MetaRowPref)
      ? (parsed?.metaRow as MetaRowPref)
      : DEFAULT_EDITOR_PREFS.metaRow;
    const textAlignExplicit = parsed?.textAlignExplicit === true;
    return {
      mode: parsed?.mode === 'markup' ? 'markup' : 'rich',
      // Явный `left` уважаем только с флагом: иначе это дефолт прошлой
      // итерации, и возврат к выключке не случился бы на уже сохранённых данных.
      textAlign: textAlignExplicit && parsed?.textAlign === 'left' ? 'left' : 'justify',
      textAlignExplicit,
      railCollapsed:
        typeof parsed?.railCollapsed === 'boolean'
          ? parsed.railCollapsed
          : DEFAULT_EDITOR_PREFS.railCollapsed,
      metaRow,
      metaAfterProse:
        typeof parsed?.metaAfterProse === 'boolean'
          ? parsed.metaAfterProse
          : DEFAULT_EDITOR_PREFS.metaAfterProse,
    };
  } catch {
    return { ...DEFAULT_EDITOR_PREFS };
  }
}

/**
 * Видна ли нижняя строка редактора при текущей плотности.
 *
 * `auto` — «на телефоне не мешаем»: строка скрыта, на полной плотности остаётся.
 * Явный выбор пользователя сильнее плотности — как и у режима интерфейса.
 */
export function isMetaRowVisible(prefs: EditorPrefs, isCompact: boolean): boolean {
  if (prefs.metaRow === 'always') return true;
  if (prefs.metaRow === 'hidden') return false;
  return !isCompact;
}

/** Записать одно поле настроек редактора и оповестить подписчиков. */
export function setEditorPref<K extends keyof EditorPrefs>(key: K, value: EditorPrefs[K]): void {
  const next = { ...getEditorPrefs(), [key]: value };
  // Любая правка выравнивания — явный выбор: после неё `left` больше не
  // считается легаси-дефолтом и переживает перезагрузку.
  if (key === 'textAlign') next.textAlignExplicit = true;
  setString(STORAGE_KEYS.editorPrefs, JSON.stringify(next));
  for (const listener of [...editorPrefsListeners]) listener(next);
}

/** Подписка на изменения настроек редактора (одна на всё приложение). */
export function subscribeEditorPrefs(listener: EditorPrefsListener): () => void {
  editorPrefsListeners.add(listener);
  return () => {
    editorPrefsListeners.delete(listener);
  };
}
