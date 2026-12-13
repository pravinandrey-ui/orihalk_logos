/**
 * Отметка о суточной копии пространства: кто и когда снимал копию и как выглядела
 * библиотека в тот момент. Нужна, чтобы старт приложения не переписывал копию
 * заново, если с прошлой копии книги не менялись.
 *
 * Отпечаток считается по уже загруженным в память записям книг и индексу — это
 * дешёвое хеширование строк, а не сериализация библиотеки с историями. В него
 * входят `books`/`chapters`/`entities`: текст главы, шапка и Библия. Настройки,
 * промпты и вложения в отпечаток не входят — это не «библиотека»; их изменение
 * не должно заставлять переписывать весь конверт.
 */
import { getString, setString } from './localStore';
import { digestText, recordDigest } from './storage/memoryCache';
import { STORAGE_KEYS } from './storageKeys';
import { isWorkspaceCopyName, type WorkspaceCopyInfo } from './workspaceCopies';

export interface WorkspaceCopyMarker {
  /** Отпечаток библиотеки на момент записи файла. */
  fingerprint: string;
  /** Имя файла, который соответствует этому отпечатку. */
  name: string;
}

/** Отпечаток библиотеки: сводка по записям + хеш сырого индекса. */
export function libraryFingerprint(): string {
  const index = getString(STORAGE_KEYS.booksIndex) ?? '';
  return [
    digestText(index),
    recordDigest('books'),
    recordDigest('chapters'),
    recordDigest('entities'),
    // Обложки/иллюстрации: без них копия «актуальна» после добавления вложений.
    recordDigest('assets'),
  ].join('|');
}

/** Прочитать отметку; битая или чужая запись считается отсутствием отметки. */
export function readWorkspaceCopyMarker(): WorkspaceCopyMarker | null {
  const raw = getString(STORAGE_KEYS.workspaceCopyStamp);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<WorkspaceCopyMarker>;
    if (
      typeof value.fingerprint !== 'string' ||
      typeof value.name !== 'string' ||
      !isWorkspaceCopyName(value.name)
    ) {
      return null;
    }
    return { fingerprint: value.fingerprint, name: value.name };
  } catch {
    return null;
  }
}

/**
 * Отметить копию как актуальную. `fingerprint` — отпечаток до записи файла:
 * если библиотека менялась, пока шёл экспорт, при следующем старте отпечаток
 * не совпадёт и копия будет снята заново.
 */
export function markWorkspaceCopy(name: string, fingerprint: string): void {
  if (!isWorkspaceCopyName(name)) return;
  // Отказ записи не критичен: следующий запуск просто снимет копию ещё раз.
  setString(STORAGE_KEYS.workspaceCopyStamp, JSON.stringify({ fingerprint, name }));
}

/**
 * Копия в папке, которая ещё соответствует текущей библиотеке. `null`, когда
 * отметки нет, файл удалён или книги менялись с момента копии.
 */
export function upToDateWorkspaceCopy(
  copies: readonly WorkspaceCopyInfo[]
): WorkspaceCopyInfo | null {
  const marker = readWorkspaceCopyMarker();
  if (!marker) return null;
  const copy = copies.find(item => item.name === marker.name);
  if (!copy) return null;
  return marker.fingerprint === libraryFingerprint() ? copy : null;
}
