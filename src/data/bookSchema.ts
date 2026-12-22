import type { Book, CalendarDayMark, Chapter, ChapterEpigraph } from '../types/book';
import { EPIGRAPH_LIMITS } from '../types/chapter';
import { normalizeCover } from '../types/cover';
import { bookForm } from './workTypes';
import { isPromptSetId } from '../agents/prompts/sets/types';
import { normalizeIdeas } from '../utils/chapterIdeas';
import { AppError } from '../utils/appError';
import { reportError } from '../utils/errorReporter';
import { generateId } from '../utils/ids';
import { normalizeGoalPlan } from '../utils/writingGoals';
import {
  DEFAULT_TERM_KIND,
  TERM_LIMITS,
  type BookTerm,
  type BookTermKind,
} from '../types/glossary';

/**
 * Схема книги: версия как базовая точка отсчёта, а не цепочка преобразований.
 *
 * До v5 приложение знало все прошлые форматы и чинило их при открытии
 * (`utils/bookMigrations.ts`): переносило описания сущностей, достраивало жанры,
 * зажимало оценки. Каждая такая правка была скрытым вторым путём записи, и
 * ошибка в ней меняла документ пользователя молча.
 *
 * Теперь наоборот: **v5 — единственный формат, который приложение понимает**.
 * При чтении сверяем версию и честно сообщаем в журнал, если она другая, но
 * документ не переписываем — путь переноса чужого текста один, «Импорт книги из
 * файла», и он нормализует данные сам.
 */

/** Текущая версия схемы книги. Старше — не открываем, новее — не понимаем. */
export const BOOK_SCHEMA_VERSION = 5;

/** Книга записана текущей версией схемы. */
function isCurrentBookSchema(book: Pick<Book, 'schemaVersion'>): boolean {
  return book.schemaVersion === BOOK_SCHEMA_VERSION;
}

/** Штамп версии при создании, импорте и сохранении новой книги. */
export function stampBookSchema<T extends Book>(book: T): T {
  return isCurrentBookSchema(book) ? book : { ...book, schemaVersion: BOOK_SCHEMA_VERSION };
}

/**
 * Книга, прочитанная из хранилища: штампуем и — если версия не наша — пишем след
 * в журнал ошибок. Преобразований нет принципиально: молчаливая «починка»
 * документа и есть тот второй путь записи, от которого мы ушли.
 *
 * Книга без поля версии — норма для данных, созданных до v5: она получает штамп
 * без записи в журнал (это ожидаемое состояние, а не сбой).
 */
export function normalizeLoadedBook(book: Book): Book {
  const withForm = book.form ? book : { ...book, form: bookForm(book) };
  const withPromptSet = withGoals(
    withCalendarMarks(
      withIgnoredIssues(
        withAuthorIdeas(withTerms(withEpigraphs(normalizeCoverField(normalizeBookPromptSet(withForm)))))
      )
    )
  );
  if (isCurrentBookSchema(withPromptSet)) return withPromptSet;

  if (typeof withPromptSet.schemaVersion === 'number') {
    reportError(
      new AppError(
        `Книга «${book.title}» записана схемой v${book.schemaVersion}, приложение знает v${BOOK_SCHEMA_VERSION}`,
        { code: 'validation', context: { bookId: book.id, schemaVersion: book.schemaVersion } }
      ),
      'book:schema',
      { silent: true }
    );
    // Будущую схему не штампуем текущей: иначе первое же сохранение молча
    // понизило бы версию и переписало книгу форматом, которого она новее.
    if (withPromptSet.schemaVersion > BOOK_SCHEMA_VERSION) return withPromptSet;
  }

  return stampBookSchema(withPromptSet);
}

/** Цели книги: старые `{ targetChars }` читаются как общая цель, битые снимаются. */
function withGoals(book: Book): Book {
  if (book.writingGoal === undefined && book.publicationGoal === undefined) return book;
  const next: Book = { ...book };
  if (book.writingGoal !== undefined) {
    const writingGoal = normalizeGoalPlan(book.writingGoal, book);
    if (writingGoal) next.writingGoal = writingGoal;
    else delete next.writingGoal;
  }
  if (book.publicationGoal !== undefined) {
    const publicationGoal = normalizeGoalPlan(book.publicationGoal, book);
    if (publicationGoal) next.publicationGoal = publicationGoal;
    else delete next.publicationGoal;
  }
  return next;
}

const CALENDAR_MARKS: readonly CalendarDayMark[] = ['weekend', 'vacation', 'holiday'];

/** Пометки календаря: только валидные даты и известные виды, пустое поле снимается. */
function withCalendarMarks(book: Book): Book {
  if (book.calendarMarks === undefined) return book;
  const clean: Record<string, CalendarDayMark> = {};
  if (book.calendarMarks && typeof book.calendarMarks === 'object' && !Array.isArray(book.calendarMarks)) {
    for (const [day, mark] of Object.entries(book.calendarMarks)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      if (!CALENDAR_MARKS.includes(mark as CalendarDayMark)) continue;
      clean[day] = mark as CalendarDayMark;
    }
  }
  if (Object.keys(clean).length === 0) {
    const { calendarMarks: _drop, ...rest } = book;
    return rest;
  }
  return { ...book, calendarMarks: clean };
}

/**
 * Терпимое чтение набора промптов книги.
 *
 * Набор мог быть удалён из реестра (или прийти из чужого файла): неизвестный id
 * снимается с документа, то есть книга работает на базовых текстах. Сам текст
 * книги при чтении не переписывается — снятие видно только в памяти и в
 * следующем сохранении, а `resolvePromptSetId` и без него вернул бы `base`.
 */
function normalizeBookPromptSet(book: Book): Book {
  if (book.promptSetId === undefined) return book;
  if (isPromptSetId(book.promptSetId)) return book;
  return { ...book, promptSetId: undefined };
}

/**
 * Терпимое чтение игнорированных причин: только строки, без пустых и повторов.
 *
 * Поля нет у книг, где автора ещё не игнорировал причины, и это норма — миграция
 * не нужна. Дубли убираются, потому что список — множество ключей, и повторы
 * раздували бы его на каждом сохранении.
 */
function withIgnoredIssues(book: Book): Book {
  if (book.ignoredIssueKeys === undefined) return book;
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(book.ignoredIssueKeys) ? book.ignoredIssueKeys : []) {
    const key = typeof raw === 'string' ? raw.trim() : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return { ...book, ignoredIssueKeys: keys };
}

/**
 * Терпимое чтение авторских идей главы: маркеры списка, пустые строки и повторы
 * снимает `normalizeIdeas`, пустой результат — это «своих идей нет», и поле
 * снимается целиком (как у `ideasInWork`).
 *
 * Поля нет у книг, написанных до авторских идей, и это норма — миграции не
 * нужно; книга же и есть владелец поля, поэтому новых ключей хранилища не
 * появляется и бэкап переносит идеи вместе с документом.
 */
function withAuthorIdeas(book: Book): Book {
  if (!book.chapters.some(chapter => chapter.authorIdeas !== undefined)) return book;
  const chapters: Chapter[] = book.chapters.map(chapter => {
    if (chapter.authorIdeas === undefined) return chapter;
    const clean = normalizeIdeas(chapter.authorIdeas);
    if (clean.length === 0) {
      const { authorIdeas: _cleared, ...rest } = chapter;
      return rest as Chapter;
    }
    return { ...chapter, authorIdeas: clean };
  });
  return { ...book, chapters };
}

/**
 * Терпимое чтение обложки: у книги без поля обложки нет (это норма — миграции не
 * нужно), а битые значения (чужая версия, обрезанный JSON) падают на дефолт
 * вместо падения открытия книги.
 */
function normalizeCoverField(book: Book): Book {
  if (book.cover === undefined) return book;
  const cover = normalizeCover(book.cover);
  return { ...book, cover };
}

/**
 * Терпимое чтение эпиграфов: пустой текст и пустая подпись — это «эпиграфа
 * нет», а не пустая рамка над главой. Поля нет у книг, написанных до эпиграфов,
 * и это норма: миграция не нужна.
 */
function withEpigraphs(book: Book): Book {
  if (!book.chapters.some(chapter => chapter.epigraph !== undefined)) return book;
  const chapters: Chapter[] = book.chapters.map(chapter => {
    const epigraph = normalizeEpigraph(chapter.epigraph);
    if (!epigraph) {
      if (chapter.epigraph === undefined) return chapter;
      const { epigraph: _drop, ...rest } = chapter;
      return rest as Chapter;
    }
    if (
      chapter.epigraph &&
      chapter.epigraph.text === epigraph.text &&
      (chapter.epigraph.source ?? '') === (epigraph.source ?? '')
    ) {
      return chapter;
    }
    return { ...chapter, epigraph };
  });
  return { ...book, chapters };
}

/** Эпиграф или `null`: обрезка, схлопывание пустых строк, лимиты длины. */
export function normalizeEpigraph(
  epigraph: ChapterEpigraph | undefined
): ChapterEpigraph | null {
  if (!epigraph) return null;
  const text = String(epigraph.text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, EPIGRAPH_LIMITS.lines)
    .join('\n')
    .slice(0, EPIGRAPH_LIMITS.text);
  if (!text) return null;
  const source = String(epigraph.source ?? '').trim().slice(0, EPIGRAPH_LIMITS.source);
  return source ? { text, source } : { text };
}

/**
 * Словарь книги при чтении: обрезка, лимиты, дедуп по термину и по id.
 *
 * Дедуп по термину без учёта регистра: «АК» и «ак» в словаре — одна запись,
 * иначе счётчик употреблений делил бы одно слово на две строки. Побеждает
 * первая запись: она пришла раньше и её расшифровка — та, что автор видел.
 */
function withTerms(book: Book): Book {
  if (book.terms === undefined) return book;
  const terms = normalizeBookTerms(book.terms);
  return { ...book, terms };
}

export function normalizeBookTerms(input: BookTerm[]): BookTerm[] {
  const seenTerms = new Set<string>();
  const seenIds = new Set<string>();
  const result: BookTerm[] = [];

  for (const raw of Array.isArray(input) ? input : []) {
    const term = String(raw?.term ?? '').trim().slice(0, TERM_LIMITS.term);
    const definition = String(raw?.definition ?? '').trim().slice(0, TERM_LIMITS.definition);
    if (!term || !definition) continue;
    const key = term.toLowerCase();
    if (seenTerms.has(key)) continue;
    seenTerms.add(key);

    let id = String(raw?.id ?? '').trim() || generateId();
    if (seenIds.has(id)) id = generateId();
    seenIds.add(id);

    const kind: BookTermKind = raw?.kind === 'abbr' ? 'abbr' : DEFAULT_TERM_KIND;
    const explained = Number(raw?.explainedChapter);
    const entry: BookTerm = { id, term, definition, kind };
    if (Number.isFinite(explained) && explained > 0) entry.explainedChapter = Math.trunc(explained);
    result.push(entry);
    if (result.length >= TERM_LIMITS.count) break;
  }

  return result;
}
