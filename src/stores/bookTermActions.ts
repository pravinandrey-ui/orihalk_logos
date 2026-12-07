/**
 * Срез стора «эпиграф и словарь терминов».
 *
 * Вынесен по тому же шву, что и `bookEntityActions`: все действия делают одно —
 * собирают новую книгу, инвалидируют кэш контекста, пишут в хранилище и кладут
 * её в стор. Запись остаётся **одной**: фабрика получает `set`/`get` того же
 * стора, поэтому второго пути записи нет.
 *
 * Почему словарь живёт в книге, а не в отдельном ключе: `Book.terms` покрыт
 * бэкапом и зеркалом сам, новых ключей хранения не появляется, и словарь не
 * может разъехаться с книгой при переносе.
 *
 * `BookState` импортируется только как тип: рантайм-цикла между файлами нет.
 */
import type { StoreApi } from 'zustand';
import type { Book, Chapter, ChapterEpigraph } from '../types/book';
import type { BookTerm, BookTermKind } from '../types/glossary';
import type { BookState } from './useBookStore';
import { normalizeBookTerms, normalizeEpigraph } from '../data/bookSchema';
import { generateId } from '../utils/ids';
import { invalidateContextCache } from '../utils/contextBuilder';
import { saveBookToStorage } from '../utils/storage';

type TermActionKey =
  | 'setChapterEpigraph'
  | 'setBookTerms'
  | 'addTerm'
  | 'patchTerm'
  | 'removeTerm'
  | 'markTermExplained';

type TermActions = Pick<BookState, TermActionKey>;

/** Новая книга с теми же полями, но обновлённой отметкой времени. */
function touched(book: Book, patch: Partial<Book>): Book {
  return { ...book, ...patch, updatedAt: Date.now() };
}

export function createTermActions(
  set: StoreApi<BookState>['setState'],
  get: StoreApi<BookState>['getState']
): TermActions {
  /** Общая запись: кэш контекста инвалидируется, книга уходит в хранилище. */
  const write = (updated: Book) => {
    const current = get().currentBook;
    if (!current) return;
    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({ currentBook: updated });
  };

  const withTerms = (updater: (terms: BookTerm[]) => BookTerm[]): void => {
    const current = get().currentBook;
    if (!current) return;
    const next = updater(current.terms ?? []);
    write(touched(current, { terms: next }));
  };

  return {
    setChapterEpigraph: (chapterId, epigraph) => {
      const current = get().currentBook;
      if (!current) return;
      const normalized: ChapterEpigraph | null = normalizeEpigraph(epigraph ?? undefined);
      const chapters: Chapter[] = current.chapters.map(chapter => {
        if (chapter.id !== chapterId) return chapter;
        if (!normalized) {
          if (chapter.epigraph === undefined) return chapter;
          const { epigraph: _drop, ...rest } = chapter;
          return rest as Chapter;
        }
        return { ...chapter, epigraph: normalized };
      });
      // Ничего не изменилось — книгу не переписываем (лишняя запись = лишний срез).
      const same =
        JSON.stringify(chapters.map(chapter => chapter.epigraph ?? null)) ===
        JSON.stringify(current.chapters.map(chapter => chapter.epigraph ?? null));
      if (same) return;
      write(touched(current, { chapters }));
    },

    setBookTerms: terms => {
      withTerms(() => normalizeBookTerms(terms));
    },

    addTerm: input => {
      const term = input.term.trim();
      const definition = input.definition.trim();
      if (!term || !definition) return;
      const kind: BookTermKind = input.kind === 'abbr' ? 'abbr' : 'term';
      withTerms(terms => normalizeBookTerms([...terms, { id: generateId(), term, definition, kind }]));
    },

    patchTerm: (id, patch) => {
      withTerms(terms =>
        normalizeBookTerms(
          terms.map(term => (term.id === id ? { ...term, ...patch, id } : term))
        )
      );
    },

    removeTerm: id => {
      withTerms(terms => terms.filter(term => term.id !== id));
    },

    /**
     * Термин расшифрован сноской в главе N — отметка об этом.
     *
     * Пишется только действием «Расшифровать сноской» после того, как автор
     * подтвердил вставку: молча текст главы не правится, поэтому и отметка не
     * появляется «сама».
     */
    markTermExplained: (id, chapterNumber) => {
      withTerms(terms =>
        terms.map(term =>
          term.id === id ? { ...term, explainedChapter: Math.max(1, Math.trunc(chapterNumber)) } : term
        )
      );
    },
  };
}
