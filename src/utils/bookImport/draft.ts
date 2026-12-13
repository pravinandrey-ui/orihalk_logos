/**
 * Черновик разбора сторонней книги: сериализация и хранение.
 *
 * Почему черновик всё-таки на диске. Раньше мастер жил «только в памяти»: он
 * содержит полный текст книги, то есть второй экземпляр документа, и удваивал бы
 * расход квоты. Аргумент про квоту остаётся верным, поэтому решение не «хранить
 * всегда», а хранить **отдельным ключом с TTL и удалением после записи книги**:
 * F5 на середине разбора больше не стирает работу, а забытый черновик не живёт
 * вечно. Переполнение квоты честно выключает автосохранение (`setJSON` вернёт
 * `false`), а не теряет данные молча.
 *
 * Что хранится и что нет:
 *  - **хранится**: шаг, права, режим и канал, разметка, минимальный манифест
 *    рукописи, результаты наборов, метаданные, наблюдения стиля, черновик ответа;
 *  - **не хранится**: `chapters` (пересчитываются из марок), `history`/`future`
 *    (стек отмены — сессия правки, а не данные), `created` (книга уже записана).
 *
 * Модуль чистый в части `serializeDraft`/`reviveDraft`: их покрывает unit-тест,
 * а `saveDraft`/`loadDraft` только добавляют ключ хранения.
 */
import { DOCUMENT_WRITE_DEBOUNCE_MS } from '../storage/memoryCache';
import { getJSON, remove, setJSON } from '../localStore';
import { STORAGE_KEYS } from '../storageKeys';
import type {
  BookImportStep,
  ImportAnalysisMode,
  ImportChannel,
  ImportStatus,
  ImportIssueDecision,
  ImportWindow,
  ImportWindowResult,
  ImportedBookMeta,
} from '../../types/bookImport';
import { normalizeIssueDecisions } from './issueDecisions';
import type {
  ManuscriptMarkup,
  ParsedManuscript,
  ParseWarning,
} from '../manuscriptImport/types';
import type { StyleHints } from './styleHints';

/** Версия формата черновика: несовпадение — «битая запись», а не падение. */
export const BOOK_IMPORT_DRAFT_VERSION = 1;

/** Сколько черновик живёт без обращений: месяц — с запасом на возврат к рукописи. */
export const BOOK_IMPORT_DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Манифест рукописи: всё, что нужно шагам, кроме текста (он в `markup`). */
interface DraftManuscript {
  format: ParsedManuscript['format'];
  fileName: string;
  bytes: number;
  chars: number;
  suggestedTitle: string;
  suggestedGenre?: string;
  warnings: ParseWarning[];
}

export interface BookImportDraft {
  version: number;
  savedAt: number;
  step: BookImportStep;
  rightsConfirmed: boolean;
  mode: ImportAnalysisMode;
  channel: ImportChannel;
  /** Состояние прогона восстанавливается как `paused`: живых запросов после F5 нет. */
  status: ImportStatus;
  markup: ManuscriptMarkup;
  manuscript: DraftManuscript;
  windows: ImportWindow[];
  results: ImportWindowResult[];
  /**
   * Решения по замечаниям: ключ — глава + тип + текст (`issueDecisions.ts`).
   * Поля нет у черновиков, записанных до решений; чтение таких — «всё в книгу».
   */
  issueDecisions: Record<string, ImportIssueDecision>;
  activeWindow: number;
  meta: ImportedBookMeta | null;
  styleHints: StyleHints | null;
  answerDraft: string;
}

/** Вход сериализации: подмножество стора без производных полей. */
export interface DraftInput {
  step: BookImportStep;
  rightsConfirmed: boolean;
  mode: ImportAnalysisMode;
  channel: ImportChannel;
  status: ImportStatus;
  markup: ManuscriptMarkup;
  manuscript: ParsedManuscript | null;
  windows: ImportWindow[];
  results: ImportWindowResult[];
  issueDecisions: Record<string, ImportIssueDecision>;
  activeWindow: number;
  meta: ImportedBookMeta | null;
  styleHints: StyleHints | null;
  answerDraft: string;
}

/** Сборка записи черновика. `now` — для тестов TTL. */
export function serializeDraft(input: DraftInput, now = Date.now()): BookImportDraft | null {
  if (!input.manuscript) return null;
  const manuscript = input.manuscript;
  return {
    version: BOOK_IMPORT_DRAFT_VERSION,
    savedAt: now,
    step: input.step,
    rightsConfirmed: input.rightsConfirmed,
    mode: input.mode,
    channel: input.channel,
    status: input.status === 'running' ? 'paused' : input.status,
    markup: { paragraphs: manuscript.markup.paragraphs, marks: manuscript.markup.marks },
    manuscript: {
      format: manuscript.format,
      fileName: manuscript.fileName,
      bytes: manuscript.bytes,
      chars: manuscript.chars,
      suggestedTitle: manuscript.suggestedTitle,
      ...(manuscript.suggestedGenre ? { suggestedGenre: manuscript.suggestedGenre } : {}),
      warnings: manuscript.warnings,
    },
    windows: input.windows,
    results: input.results,
    issueDecisions: input.issueDecisions ?? {},
    activeWindow: input.activeWindow,
    meta: input.meta,
    styleHints: input.styleHints,
    answerDraft: input.answerDraft,
  };
}

const STEPS: BookImportStep[] = ['file', 'chapters', 'style', 'analysis', 'review', 'done'];
const STATUSES: ImportStatus[] = ['idle', 'running', 'paused', 'error'];
const MODES: ImportAnalysisMode[] = ['fast', 'full'];
const CHANNELS: ImportChannel[] = ['api', 'external', 'heuristic'];

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Разметка проверяется по форме: битая запись не должна ронять мастер. */
function isMarkup(value: unknown): value is ManuscriptMarkup {
  if (!isObject(value)) return false;
  return Array.isArray(value.paragraphs) && Array.isArray(value.marks);
}

/**
 * Чтение записи: битый, чужой по версии или просроченный черновик — `null`.
 *
 * Молчаливое «попробуем как-нибудь» здесь опаснее отказа: мастер открылся бы на
 * середине разбора с пустыми наборами.
 */
export function reviveDraft(raw: unknown, now = Date.now()): BookImportDraft | null {
  if (!isObject(raw)) return null;
  if (raw.version !== BOOK_IMPORT_DRAFT_VERSION) return null;
  if (typeof raw.savedAt !== 'number' || !Number.isFinite(raw.savedAt)) return null;
  if (now - raw.savedAt > BOOK_IMPORT_DRAFT_TTL_MS) return null;
  if (!isMarkup(raw.markup)) return null;
  if (!isObject(raw.manuscript)) return null;
  if (typeof raw.manuscript.fileName !== 'string') return null;
  if (!STEPS.includes(raw.step as BookImportStep)) return null;
  if (!MODES.includes(raw.mode as ImportAnalysisMode)) return null;
  if (!CHANNELS.includes(raw.channel as ImportChannel)) return null;

  const status = STATUSES.includes(raw.status as ImportStatus)
    ? (raw.status as ImportStatus)
    : 'paused';

  return {
    version: BOOK_IMPORT_DRAFT_VERSION,
    savedAt: raw.savedAt,
    step: raw.step as BookImportStep,
    rightsConfirmed: raw.rightsConfirmed === true,
    mode: raw.mode as ImportAnalysisMode,
    channel: raw.channel as ImportChannel,
    status: status === 'running' ? 'paused' : status,
    markup: raw.markup,
    manuscript: raw.manuscript as unknown as DraftManuscript,
    windows: Array.isArray(raw.windows) ? (raw.windows as ImportWindow[]) : [],
    results: Array.isArray(raw.results) ? (raw.results as ImportWindowResult[]) : [],
    // Старый черновик поля не знает: это «все замечания — в книгу», а не сброс.
    issueDecisions: normalizeIssueDecisions(raw.issueDecisions),
    activeWindow: typeof raw.activeWindow === 'number' ? raw.activeWindow : 0,
    meta: isObject(raw.meta) ? (raw.meta as unknown as ImportedBookMeta) : null,
    styleHints: isObject(raw.styleHints) ? (raw.styleHints as unknown as StyleHints) : null,
    answerDraft: typeof raw.answerDraft === 'string' ? raw.answerDraft : '',
  };
}

/** Сохранить черновик (дебаунс как у документов: текст больше мегабайта). */
export function saveDraft(input: DraftInput, debounceMs = DOCUMENT_WRITE_DEBOUNCE_MS): void {
  const draft = serializeDraft(input);
  if (!draft) return;
  setJSON(STORAGE_KEYS.bookImportDraft, draft, 'local', debounceMs);
}

/** Сохранить немедленно: закрытие мастера не ждёт дебаунса. */
export function saveDraftNow(input: DraftInput): void {
  saveDraft(input, 0);
}

/** Прочитать черновик: битая запись уже отброшена `reviveDraft`. */
export function loadDraft(): BookImportDraft | null {
  return reviveDraft(getJSON<unknown>(STORAGE_KEYS.bookImportDraft));
}

/** Удалить черновик: после записи книги и после «Начать заново». */
export function clearDraft(): void {
  remove(STORAGE_KEYS.bookImportDraft);
}
