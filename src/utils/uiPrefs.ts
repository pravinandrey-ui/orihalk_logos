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
/** Свёрнутость левой панели рабочей зоны — запоминается на устройстве. */
export function readSidebarCollapsed(): boolean {
  return getBoolPref(STORAGE_KEYS.workspaceSidebarCollapsed, false);
}

export function writeSidebarCollapsed(collapsed: boolean): void {
  setBoolPref(STORAGE_KEYS.workspaceSidebarCollapsed, collapsed);
}

// ── Ширины панелей рабочей зоны ────────────────────────────────────────────

export const WORKSPACE_SIDEBAR_WIDTH_MIN = 200;
export const WORKSPACE_SIDEBAR_WIDTH_MAX = 440;
export const WORKSPACE_SIDEBAR_WIDTH_DEFAULT = 256;
export const NOTES_PANEL_WIDTH_MIN = 240;
export const NOTES_PANEL_WIDTH_MAX = 440;
export const NOTES_PANEL_WIDTH_DEFAULT = 288;

export function clampWorkspaceSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return WORKSPACE_SIDEBAR_WIDTH_DEFAULT;
  return Math.min(
    WORKSPACE_SIDEBAR_WIDTH_MAX,
    Math.max(WORKSPACE_SIDEBAR_WIDTH_MIN, Math.round(value))
  );
}

export function clampNotesPanelWidth(value: number): number {
  if (!Number.isFinite(value)) return NOTES_PANEL_WIDTH_DEFAULT;
  return Math.min(NOTES_PANEL_WIDTH_MAX, Math.max(NOTES_PANEL_WIDTH_MIN, Math.round(value)));
}

export interface WorkspacePanelWidths {
  sidebar: number;
  notes: number;
}

export function getWorkspacePanelWidths(): WorkspacePanelWidths {
  const raw = getString(STORAGE_KEYS.workspacePanelWidths);
  if (!raw) {
    return {
      sidebar: WORKSPACE_SIDEBAR_WIDTH_DEFAULT,
      notes: NOTES_PANEL_WIDTH_DEFAULT,
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspacePanelWidths> | null;
    return {
      sidebar: clampWorkspaceSidebarWidth(Number(parsed?.sidebar ?? WORKSPACE_SIDEBAR_WIDTH_DEFAULT)),
      notes: clampNotesPanelWidth(Number(parsed?.notes ?? NOTES_PANEL_WIDTH_DEFAULT)),
    };
  } catch {
    return {
      sidebar: WORKSPACE_SIDEBAR_WIDTH_DEFAULT,
      notes: NOTES_PANEL_WIDTH_DEFAULT,
    };
  }
}

export function setWorkspaceSidebarWidth(width: number): void {
  const next = { ...getWorkspacePanelWidths(), sidebar: clampWorkspaceSidebarWidth(width) };
  setString(STORAGE_KEYS.workspacePanelWidths, JSON.stringify(next));
}

export function setNotesPanelWidth(width: number): void {
  const next = { ...getWorkspacePanelWidths(), notes: clampNotesPanelWidth(width) };
  setString(STORAGE_KEYS.workspacePanelWidths, JSON.stringify(next));
}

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

/** Гарнитура рукописи: книжная с засечками, без засечек или системная Georgia. */
export type EditorFontFamily = 'literata' | 'inter' | 'georgia';
export type EditorFontSize = 16 | 18 | 20 | 22;
export type EditorLineHeight = 1.5 | 1.7 | 1.85 | 2;

export const EDITOR_FONT_FAMILIES: readonly EditorFontFamily[] = [
  'literata',
  'inter',
  'georgia',
];
export const EDITOR_FONT_SIZES: readonly EditorFontSize[] = [16, 18, 20, 22];
export const EDITOR_LINE_HEIGHTS: readonly EditorLineHeight[] = [1.5, 1.7, 1.85, 2];

export const EDITOR_FONT_FAMILY_LABELS: Record<EditorFontFamily, string> = {
  literata: 'Литерата',
  inter: 'Inter',
  georgia: 'Georgia',
};

const EDITOR_FONT_FAMILY_STACKS: Record<EditorFontFamily, string> = {
  literata: '"Literata Variable", "Literata", "Merriweather", Georgia, serif',
  inter: '"Inter Variable", "Inter", ui-sans-serif, system-ui, sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
};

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
  /** Гарнитура текста рукописи (только редактор и предпросмотры прозы). */
  fontFamily: EditorFontFamily;
  /** Кегль рукописи в px; в CSS переводится в rem и следует масштабу интерфейса. */
  fontSize: EditorFontSize;
  /** Межстрочный интервал рукописи. */
  lineHeight: EditorLineHeight;
  /** Где показывать сноски главы: справа от текста (по умолчанию) или внизу. */
  footnotes: FootnotePlacement;
}

export type FootnotePlacement = 'right' | 'bottom';

/** По умолчанию — WYSIWYG, свёрнутый рейл `#` и строка объёма только на полной плотности. */
const DEFAULT_EDITOR_PREFS: EditorPrefs = {
  mode: 'rich',
  textAlign: 'justify',
  textAlignExplicit: true,
  railCollapsed: true,
  metaRow: 'auto',
  metaAfterProse: true,
  fontFamily: 'literata',
  fontSize: 16,
  lineHeight: 1.85,
  footnotes: 'right',
};

/**
 * Применить типографику рукописи к документу: CSS-переменные читает класс
 * `.manuscript-text` в `globals.css` (редактор, слой подсветки, предпросмотр).
 * Интерфейс остаётся на Inter — настройка меняет только текст рукописи.
 */
export function applyEditorTypography(prefs: EditorPrefs = getEditorPrefs()): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--editor-font-family', EDITOR_FONT_FAMILY_STACKS[prefs.fontFamily]);
  root.style.setProperty('--editor-font-size', `${prefs.fontSize / 16}rem`);
  root.style.setProperty('--editor-line-height', String(prefs.lineHeight));
}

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
    const fontFamily = EDITOR_FONT_FAMILIES.includes(parsed?.fontFamily as EditorFontFamily)
      ? (parsed?.fontFamily as EditorFontFamily)
      : DEFAULT_EDITOR_PREFS.fontFamily;
    const fontSize = EDITOR_FONT_SIZES.includes(parsed?.fontSize as EditorFontSize)
      ? (parsed?.fontSize as EditorFontSize)
      : DEFAULT_EDITOR_PREFS.fontSize;
    const lineHeight = EDITOR_LINE_HEIGHTS.includes(parsed?.lineHeight as EditorLineHeight)
      ? (parsed?.lineHeight as EditorLineHeight)
      : DEFAULT_EDITOR_PREFS.lineHeight;
    return {
      footnotes: parsed?.footnotes === 'bottom' ? 'bottom' : 'right',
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
      fontFamily,
      fontSize,
      lineHeight,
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
  applyEditorTypography(next);
  for (const listener of [...editorPrefsListeners]) listener(next);
}

/** Подписка на изменения настроек редактора (одна на всё приложение). */
export function subscribeEditorPrefs(listener: EditorPrefsListener): () => void {
  editorPrefsListeners.add(listener);
  return () => {
    editorPrefsListeners.delete(listener);
  };
}


// ── Экспорт и сноски ────────────────────────────────────────────────────────

/**
 * Вариантные главы при выгрузке рукописи: экспертный параметр, живёт в
 * настройках, а не в основном сценарии экспорта. По умолчанию выключен —
 * «одна история, один финал».
 */
export function getExportVariants(): boolean {
  return getBoolPref('orichalc.exportVariants', false);
}

export function setExportVariants(value: boolean): void {
  setBoolPref('orichalc.exportVariants', value);
}
