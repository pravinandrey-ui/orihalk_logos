/**
 * JSON-перенос книги: разбор и сериализация документа.
 *
 * Вынесено из стора, потому что это чистые функции над строкой: проверка
 * структуры, замена занятого id, отметка времени. Стору остаётся запись в
 * хранилище и `set` — бюджет `stores/useBookStore.ts` ограничен, а логика здесь
 * тестируется без zustand.
 */
import type { Book, Chapter } from '../types/book';
import { stampBookSchema } from '../data/bookSchema';
import { BRAND } from './brand';
import { generateId } from './ids';

type PreparedBook =
  | { ok: true; book: Book }
  | { ok: false; error: string };

/**
 * Главы пригодны к записи: каждая — объект с id, названием и текстом.
 *
 * `Array.isArray` недостаточно: `chapters: [null]` проходил проверку и падал уже
 * при сборке книги. Импорт чужого файла — единственный путь недоверенных данных,
 * поэтому форму проверяем до записи.
 */
export function hasValidChapters(value: unknown): value is Chapter[] {
  if (!Array.isArray(value)) return false;
  return value.every(chapter => {
    if (!chapter || typeof chapter !== 'object') return false;
    const c = chapter as Partial<Chapter>;
    return (
      typeof c.id === 'string' &&
      typeof c.title === 'string' &&
      typeof c.content === 'string' &&
      typeof c.number === 'number'
    );
  });
}

/**
 * Разбирает экспортированный JSON книги. `isExisting` отвечает, занят ли id:
 * импорт своей же копии не должен перетереть исходную книгу, поэтому id и
 * название помечаются как копия.
 */
export function prepareBookFromJson(jsonStr: string, isExisting: (id: string) => boolean): PreparedBook {
  let parsed: Book;
  try {
    parsed = JSON.parse(jsonStr) as Book;
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error && error.message ? error.message : 'Ошибка парсинга JSON',
    };
  }

  if (!parsed || !parsed.id || !parsed.title || !hasValidChapters(parsed.chapters)) {
    return {
      ok: false,
      error: `Структура JSON не соответствует формату книги ${BRAND.name}`,
    };
  }

  const book: Book = stampBookSchema({ ...parsed, updatedAt: Date.now() });
  if (isExisting(book.id)) {
    book.id = generateId();
    book.title = `${book.title} (копия)`;
  }
  return { ok: true, book };
}
