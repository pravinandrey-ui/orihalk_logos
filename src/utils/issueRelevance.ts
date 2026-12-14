/**
 * Уместность предупреждений: какие причины вообще стоит показывать сейчас.
 *
 * Реестр причин (`utils/bookIssue.ts` + `utils/bookDiagnostics.ts`) остаётся
 * полным — это слой чтения «что вообще не так», и в «Аналитике» он таким и
 * должен быть. Бейдж рабочей зоны отвечает на другой вопрос: «что делать
 * именно на этом шаге». Поэтому пороги живут здесь, а не в сборщике: он не
 * знает, что у пользователя только что открыта пустая глава.
 *
 * Пороги — именованные константы, чтобы их можно было подкрутить без правки
 * логики, и они покрыты тестами (`utils/__tests__/issueRelevance.test.ts`).
 */
import type { Book, GenerationStepId } from '../types/book';
import { bookVolume } from './volumeCounters';
import { resolveChapterWordRange } from './chapterVolume';
import { notificationIssues, type BookIssue } from './bookIssue';

/** Сколько слов в книге делает её «начатой» (плюс признак — прогон «Текста»). */
export const STARTED_WORDS = 300;

/** Меньше этого числа слов глава считается ещё не написанной: план не советуем. */
export const CHAPTER_IN_PROGRESS_WORDS = 150;

/**
 * Доля нижней границы объёма, до которой недобор считается «главой в работе».
 *
 * 1 — ровно нижняя граница коридора книги: пока в главе меньше слов, чем требует
 * книга, и текст ни разу не прогонялся, предупреждение «вне коридора» — шум.
 * Отдельная константа, чтобы порог можно было подкрутить без правки логики.
 */
const CHAPTER_UNDERFILL_RATIO = 1;

/** Шаги по умолчанию: у книги без `generationConfig` они считаются настроенными. */
const DEFAULT_STEPS: GenerationStepId[] = ['plan', 'text', 'critique', 'revision', 'world'];

/**
 * Почему причина скрыта из бейджа.
 *
 *  - `book-not-started` — книга ещё не начата: бриф и стиль не советуем раньше времени;
 *  - `chapter-in-progress` — глава ещё пишется: «текст есть, плана нет» подождёт;
 *  - `world-never-ran` — «Мир» ни разу не запускался: Библия пуста по замыслу;
 *  - `stage-not-reached` — этап не входит в настройки книги, значит причина неприменима;
 *  - `frontier-not-reached` — отставание Библии ещё не мешает следующему шагу:
 *    впереди нет главы с планом или текстом.
 *
 * Код вынесен наружу: его видно в тестах и можно напечатать при отладке.
 */
type SuppressionReason =
  | 'book-not-started'
  | 'chapter-in-progress'
  | 'world-never-ran'
  | 'stage-not-reached'
  | 'frontier-not-reached'
  | 'imported-book';

/** Шаги поколения книги: у старых книг поля нет — работает дефолт. */
export function generationSteps(book: Book | null | undefined): GenerationStepId[] {
  return book?.generationConfig?.steps ?? DEFAULT_STEPS;
}

/** «Мир» настроен у этой книги: без него Библия не обновляется по замыслу. */
function isWorldStageConfigured(book: Book | null | undefined): boolean {
  return generationSteps(book).includes('world');
}

/** «Текст» уже прогонялся хотя бы для одной главы (провенанс прогона). */
function hasTextRun(book: Book | null | undefined): boolean {
  return (book?.chapters ?? []).some(chapter =>
    (chapter.run?.stages ?? []).some(stage => stage.kind === 'prose')
  );
}

/**
 * «Мир» уже запускался хоть раз.
 *
 * Признак — провенанс прогона (`run.stages`), а не `bibleUpdatedAt`: отметка
 * обновляется и слиянием сущностей из других входов, а нам нужен именно факт
 * выполненного шага.
 */
export function hasWorldRun(book: Book | null | undefined): boolean {
  return (book?.chapters ?? []).some(chapter =>
    (chapter.run?.stages ?? []).some(stage => stage.kind === 'world')
  );
}

/** Книга «начата»: есть прогон «Текста» или набрано достаточно слов. */
export function isBookStarted(book: Book | null | undefined): boolean {
  if (!book) return false;
  if (hasTextRun(book)) return true;
  return bookVolume(book.chapters).words >= STARTED_WORDS;
}

/**
 * Есть ли глава **после** указанной, у которой уже есть план или текст.
 *
 * Порог не по номеру «последняя глава», а по факту работы впереди: у книги можно
 * писать главы вне порядка, а отставание Библии начинает мешать только когда
 * следующая глава уже планируется или пишется.
 */
function hasWorkBeyondChapter(
  book: Book | null | undefined,
  chapterNumber: number
): boolean {
  return (book?.chapters ?? []).some(
    chapter =>
      chapter.number > chapterNumber &&
      Boolean((chapter.plan ?? '').trim() || (chapter.content ?? '').trim())
  );
}

/**
 * Глава пришла из файла, а не написана в приложении.
 *
 * У старых импортов нет `chapterCount`; границу задаёт время записи текста:
 * всё, что появилось позже `importedAt`, — новая глава, и план у неё снова
 * требуется. Без этого fallback «текущее число глав» скрывал бы и новые главы.
 */
function isImportedChapter(
  book: Book | null | undefined,
  chapter: Book['chapters'][number]
): boolean {
  if (!book?.importSource) return false;
  const count = book.importSource.chapterCount;
  if (typeof count === 'number') return chapter.number <= count;
  const importedAt = book.importSource.importedAt;
  if (typeof importedAt === 'number' && typeof chapter.contentUpdatedAt === 'number') {
    // Допуск на запись главы в той же транзакции импорта.
    return chapter.contentUpdatedAt <= importedAt + 5_000;
  }
  return chapter.number <= book.chapters.length;
}

/**
 * Правило уместности для одной причины: `null` — показывать, иначе причина
 * скрытия. Неизвестные коды не скрываются: фильтр не должен «терять» причины
 * молча, когда в реестр добавили новый код.
 */
export function explainIssueSuppression(
  issue: BookIssue,
  book: Book | null | undefined,
  chapterId: string | null | undefined
): SuppressionReason | null {
  if (!book) return null;

  switch (issue.code) {
    // Совет про бриф, стиль и граф имеет смысл, когда книга уже пишется.
    // Структурная причина графа — того же класса: пока книга не начата, ветки
    // ещё никто не проводил, и предупреждение о графе было бы шумом.
    case 'no-brief':
    case 'no-style':
    case 'narrative-graph':
      if (book.importSource) return 'imported-book';
      return isBookStarted(book) ? null : 'book-not-started';

    case 'chapter-without-plan':
    case 'chapter-plan-no-text': {
      const chapter = book.chapters.find(entry => entry.id === (issue.chapterId ?? chapterId));
      if (!chapter) return null;
      // Импортированная рукопись — законченный текст без планов. Требовать план
      // у загруженной главы значит называть норму импорта долгом генерации.
      if (isImportedChapter(book, chapter)) return 'imported-book';
      return bookVolume([chapter]).words < CHAPTER_IN_PROGRESS_WORDS
        ? 'chapter-in-progress'
        : null;
    }

    // Объём судим только по готовому тексту. Пока глава в работе — меньше
    // нижней границы коридора и «Текст» ни разу не прогонялся по провенансу —
    // «вне коридора 800–1600» на 79 словах это шум, а не совет. В «Аналитике»
    // причина остаётся: это реестр «что вообще не так».
    case 'chapter-out-of-range': {
      const chapter = book.chapters.find(entry => entry.id === (issue.chapterId ?? chapterId));
      if (!chapter) return null;
      const proseRun = (chapter.run?.stages ?? []).some(stage => stage.kind === 'prose');
      if (proseRun) return null;
      const lowerBound = resolveChapterWordRange(book).min * CHAPTER_UNDERFILL_RATIO;
      return bookVolume([chapter]).words < lowerBound ? 'chapter-in-progress' : null;
    }

    case 'bible-stale': {
      // «Мир» не настроен — Библия обновляется другими входами, причина не про шаг.
      if (!isWorldStageConfigured(book)) return 'stage-not-reached';
      // «Мир» ещё ни разу не запускался: пустая Библия — замысел, а не ошибка.
      if (!hasWorldRun(book)) return 'world-never-ran';
      // Отставание показываем, только когда оно уже мешает следующему шагу:
      // впереди есть глава с планом или текстом. На последней написанной главе
      // автор закрывает шаг «Мир» сам, и бейдж молчит.
      const staleFrom =
        issue.chapterNumber ??
        book.chapters.find(chapter => chapter.id === issue.chapterId)?.number;
      if (staleFrom !== undefined && !hasWorkBeyondChapter(book, staleFrom)) {
        return 'frontier-not-reached';
      }
      return null;
    }

    default:
      return null;
  }
}

/**
 * Причины для бейджа рабочей зоны: та же выборка по главе и без `info`, но
 * отфильтрованная правилами уместности. Реестр «Аналитики» не меняется.
 */
export function selectNotificationIssues(
  issues: BookIssue[],
  book: Book | null | undefined,
  chapterId: string | null | undefined
): BookIssue[] {
  return notificationIssues(issues, chapterId).filter(
    issue => explainIssueSuppression(issue, book, chapterId) === null
  );
}
