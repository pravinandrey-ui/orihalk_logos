/**
 * Совпадения набора книг с текущей библиотекой — только чтение.
 *
 * Отдельный шов от импорта: «что уже есть» сравнивает названия и `id`, «что
 * записать» — путь записи в `workspaceTransfer`. Мастер обязан показать
 * совпадения **до** записи, поэтому поиск не пишет ничего и ни от чего не
 * зависит, кроме списка книг.
 */
import { readBooksPayload } from './backupRead';
import { getBookList } from './storage';

/** Совпадение книги из файла с книгой в библиотеке. */
export interface BooksImportCollision {
  /** `id` книги из файла (по нему идёт выбор стратегии «обновить»). */
  incomingId: string;
  /** Название из файла — как его увидит автор в списке совпадений. */
  title: string;
  /** `id` — та же книга; `title` — вероятный дубль с другим `id`. */
  match: 'id' | 'title';
}

/**
 * Ключ сравнения названий книг.
 *
 * Не `normalizeChapterTitle`: тот режет заголовок до семи слов, и «Война и мир» с
 * «Война и мир. Том второй» стали бы одним совпадением — то есть предложение
 * перезаписать чужую книгу. Здесь только снятие разметки, кавычек и регистра:
 * сравниваются полные названия.
 */
export function canonicalBookTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[*_`]/g, ' ')
    .replace(/[«»„“”"'’‘]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Совпадения книг из файла с текущей библиотекой — по `id`, затем по названию.
 * Пустой список — блок «Совпадения» в мастере не рисуется и поведение прежнее.
 */
export function findBooksImportCollisions(jsonStr: string): BooksImportCollision[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return [];
  }
  const incoming = readBooksPayload(parsed);
  if (!incoming) return [];

  const existing = getBookList();
  const byId = new Set(existing.map(meta => meta.id));
  const byTitle = new Set(existing.map(meta => canonicalBookTitle(meta.title || '')));

  const collisions: BooksImportCollision[] = [];
  for (const book of incoming) {
    if (byId.has(book.id)) {
      collisions.push({ incomingId: book.id, title: book.title, match: 'id' });
      continue;
    }
    if (byTitle.has(canonicalBookTitle(book.title))) {
      collisions.push({ incomingId: book.id, title: book.title, match: 'title' });
    }
  }
  return collisions;
}
