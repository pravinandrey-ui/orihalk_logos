/**
 * Черновик-щит редактора: последний набранный текст, ещё не записанный в книгу.
 *
 * Зачем отдельный ключ. Книга пишется документом с debounce 600 мс
 * (`ChapterEditor`): если вкладка или компьютер умрёт в этом окне, хвост набора
 * пропадёт. Черновик — маленькая запись устройства, её можно перезаписать раньше
 * и чаще, не трогая документ произведения.
 *
 * Почему не вечно. Незавершённая работа устройства не должна занимать квоту:
 * запись старше `EDITOR_DRAFT_TTL_MS` считается мусором и удаляется при чтении.
 * Поэтому же ключ не едет в бэкап (`NEVER_BACKUP`): это второй экземпляр текста
 * незавершённой правки, а не данные книги.
 *
 * Что не хранится:
 *  - пустой текст (в том числе из одних пробелов) — восстанавливать нечего, а
 *    пустой черновик по кнопке «Восстановить» стёр бы главу;
 *  - текст больше `EDITOR_DRAFT_MAX_BYTES` — обрезанная копия молча потеряла бы
 *    хвост, а он и есть самое свежее.
 */
import { asRecord } from './jsonValue';
import { getJSON, getString, keys, remove, setJSON } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

/** Сколько черновик живёт без обращений: неделя — с запасом на возврат к работе. */
export const EDITOR_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Предел текста в байтах хранилища (как считает `localStore.sizeBytes`: символ
 * JS UTF-16 ≈ 2 байта). 2 МБ — потолок разумной главы; гигантский черновик не
 * сохраняется целиком, а не режется.
 */
export const EDITOR_DRAFT_MAX_BYTES = 2 * 1024 * 1024;

/** Черновик одной главы, как его отдаёт чтение. */
export interface EditorDraft {
  bookId: string;
  chapterId: string;
  text: string;
  savedAt: number;
}

/** Форма записи в хранилище: адрес главы уже в ключе, здесь только текст и время. */
interface StoredEditorDraft {
  text: string;
  savedAt: number;
}

function draftKey(bookId: string, chapterId: string): string {
  return `${STORAGE_KEYS.editorDraftPrefix}${bookId}:${chapterId}`;
}

/** Обратный разбор ключа: id книги и главы не содержат «:» (`utils/ids.ts`). */
function parseDraftKey(key: string): { bookId: string; chapterId: string } | null {
  if (!key.startsWith(STORAGE_KEYS.editorDraftPrefix)) return null;
  const rest = key.slice(STORAGE_KEYS.editorDraftPrefix.length);
  const separator = rest.indexOf(':');
  if (separator <= 0 || separator === rest.length - 1) return null;
  return { bookId: rest.slice(0, separator), chapterId: rest.slice(separator + 1) };
}

/**
 * Сохранить черновик. `false` — не сохранили (пустой/гигантский текст, нет
 * адреса или переполнена квота): вызывающий код решает, показать причину или
 * промолчать.
 *
 * Запись без второго дебаунса (`0`): 500 мс уже выдержал редактор, а черновик —
 * именно щит от аварии, его задержка на диске была бы второй задержкой подряд.
 * `now` параметром — для тестов TTL.
 */
export function saveEditorDraft(
  bookId: string,
  chapterId: string,
  text: string,
  now = Date.now()
): boolean {
  if (!bookId || !chapterId) return false;
  if (text.trim().length === 0) return false;
  if (text.length * 2 > EDITOR_DRAFT_MAX_BYTES) return false;
  const stored: StoredEditorDraft = { text, savedAt: now };
  return setJSON(draftKey(bookId, chapterId), stored, 'local', 0);
}

/**
 * Прочитать черновик главы. Просроченная, битая или чужая по форме запись
 * удаляется и читается как отсутствующая: черновик не должен пережить свой TTL
 * или уронить редактор.
 */
export function readEditorDraft(
  bookId: string,
  chapterId: string,
  now = Date.now()
): EditorDraft | null {
  if (!bookId || !chapterId) return null;
  const key = draftKey(bookId, chapterId);
  // Отсутствие ключа — самый частый случай: не трогаем хранилище впустую.
  if (getString(key) === null) return null;

  const record = asRecord(getJSON<unknown>(key));
  const text = record && typeof record.text === 'string' ? record.text : null;
  const savedAt =
    record && typeof record.savedAt === 'number' && Number.isFinite(record.savedAt)
      ? record.savedAt
      : null;
  if (text === null || savedAt === null || now - savedAt > EDITOR_DRAFT_TTL_MS) {
    remove(key);
    return null;
  }
  return { bookId, chapterId, text, savedAt };
}

/** Удалить черновик главы: после сохранения в книгу, восстановления или отказа. */
export function clearEditorDraft(bookId: string, chapterId: string): void {
  if (!bookId || !chapterId) return;
  remove(draftKey(bookId, chapterId));
}

/**
 * Все живые черновики (свежие первыми). Просроченные попутно удаляются: это и
 * есть уборка «при чтении», второй реестр не нужен.
 */
export function listEditorDrafts(now = Date.now()): EditorDraft[] {
  const drafts: EditorDraft[] = [];
  for (const key of keys()) {
    const parsed = parseDraftKey(key);
    if (!parsed) continue;
    const draft = readEditorDraft(parsed.bookId, parsed.chapterId, now);
    if (draft) drafts.push(draft);
  }
  return drafts.sort((a, b) => b.savedAt - a.savedAt);
}
