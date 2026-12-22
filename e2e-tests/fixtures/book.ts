import { expect, type Page } from '@playwright/test';
import { STORAGE_KEYS, bookKey } from '../../src/utils/storageKeys';
import type {
  Book,
  BookGenerationConfig,
  BookMetadata,
  Chapter,
  GenerationChannel,
  VersionSnapshot,
} from '../../src/types/book';
import type { PlotLine } from '../../src/types/entities';
import { BOOK_INDEX_VERSION } from '../../src/utils/storage';
import { emptyEntities, makeBook, makeChapter, makeVersion } from '../../src/test/factories';
import { registerStorageCleanup } from './storage';

/**
 * Наполнение localStorage книгой в форме `Book`: e2e-тесты рабочей зоны
 * используют свои данные (план, текст, история версий), а не автосозданную
 * книгу-образец. Ключи берём из `storageKeys` — единственного источника правды.
 *
 * Сид идёт в **localStorage**, а приложение на boot переносит записи в
 * IndexedDB и гидрирует из неё синхронный кэш. Поэтому любой тест, который
 * работает с книгами, обязан дождаться конца загрузки — для этого `gotoApp`.
 * Тесты самого хранилища сидят данные напрямую в IndexedDB
 * (`writeIndexedDbEntries` из `./storage`).
 */

// Уборка за тестом и прямая работа с IndexedDB — в `storage.ts`; реэкспорт
// оставляет у спек одну привычную точку входа.
export {
  readIndexedDbKeys,
  readIndexedDbValue,
  readRecordValue,
  registerStorageCleanup,
  waitForIndexedDbValue,
  writeIndexedDbEntries,
} from './storage';

/**
 * Глава сида: любое подмножество полей `Chapter`, история версий — без
 * `wordCount` (его считает фабрика: одно правило подсчёта на всё приложение).
 */
export type ChapterFixture = Partial<Omit<Chapter, 'contentHistory'>> & {
  contentHistory?: Array<Partial<VersionSnapshot>>;
};

/**
 * Сид книги: форма берётся у домена (`Book`), а не переписывается здесь.
 *
 * Обязательны только те поля, которые спеки читают в ассертах (id/title/genre/
 * synopsis/chapters). Остальное — `Partial<Book>`: пайплайн, бриф, per-book
 * переопределения передаются ровно в том виде, в каком их понимает приложение.
 * Плоские удобства ниже (`plotLines`, `targetChapterCount`, `generationChannel`)
 * — не поля `Book`, а короткая запись для сида: фикстура раскладывает их по
 * местам (`entities.plotLines`, `generationConfig`).
 */
export interface BookFixture
  extends Partial<Omit<Book, 'id' | 'title' | 'genre' | 'synopsis' | 'chapters'>> {
  id: string;
  title: string;
  genre: string;
  synopsis: string;
  chapters: ChapterFixture[];
  /** Сюжетные линии Библии: из них считается прогресс финала («Арки и финал»). */
  plotLines?: PlotLine[];
  /** Целевое число глав книги: из него считается остаток до финала. */
  targetChapterCount?: number;
  /**
   * Legacy-канал прогона (`Book.generationConfig.channel`): старые книги хранили
   * `api`/`external`, и он перекрывал режимы этапов. Новые сборки поле не пишут.
   */
  generationChannel?: GenerationChannel;
  /**
   * Метка черновика мастера **в индексе** (`BookMetadata.wizardDraft`).
   *
   * Карточка списка читает её из индекса, а не из документа книги, и только она
   * решает, выключен ли пункт «Переименовать…». Сид кладёт готовую метку: полный
   * черновик (`WizardDraft.fields`) для карточки не нужен.
   */
  wizardDraftBadge?: { step: number; savedAt: number };
}

/** Глава сида в доменной форме: обязательные поля и `wordCount` — от фабрики. */
function toStoredChapter(chapter: ChapterFixture): Chapter {
  return makeChapter({
    ...chapter,
    plan: chapter.plan ?? '',
    content: chapter.content ?? '',
    contentHistory: (chapter.contentHistory ?? []).map(version => makeVersion(version)),
  });
}

/**
 * Книга сида: форма и дефолты — у фабрики (`makeBook`), фикстура только
 * раскладывает плоские удобства (`plotLines`, `targetChapterCount`,
 * `generationChannel`) по местам домена.
 */
function toStoredBook(fixture: BookFixture): Book {
  const {
    plotLines,
    targetChapterCount,
    generationChannel,
    chapters,
    entities,
    wizardDraftBadge: _draftBadge,
    ...rest
  } = fixture;
  const generationConfig: BookGenerationConfig | undefined =
    rest.generationConfig ??
    (targetChapterCount || generationChannel
      ? {
          steps: ['plan', 'text', 'world'],
          targetChapterCount: targetChapterCount ?? 1,
          pauseBetweenChapters: true,
          ...(generationChannel ? { channel: generationChannel } : {}),
        }
      : undefined);

  const book = makeBook({
    ...rest,
    entities: { ...emptyEntities(), ...entities, plotLines: plotLines ?? entities?.plotLines ?? [] },
    chapters: (chapters ?? []).map(toStoredChapter),
    ...(generationConfig ? { generationConfig } : {}),
  });

  return { ...book, bibleUpdatedAt: book.bibleUpdatedAt ?? book.updatedAt };
}

/** Запись индекса книг: ровно те поля, что читает карточка списка. */
export function toStoredMetadata(fixture: BookFixture): BookMetadata {
  const book = toStoredBook(fixture);
  return {
    id: book.id,
    title: book.title,
    genre: book.genre,
    synopsis: book.synopsis,
    kind: book.kind ?? 'book',
    form:
      book.form ??
      (book.kind === 'story' ? 'story' : book.kind === 'collection' ? 'collection' : 'novel'),
    chapterCount: book.chapters.length,
    totalWords: book.chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0),
    totalChars: book.chapters.reduce((sum, chapter) => sum + chapter.content.length, 0),
    createdAt: book.createdAt,
    updatedAt: book.updatedAt,
    ...(book.seriesId ? { seriesId: book.seriesId } : {}),
    hasSummaries: book.chapters.some(chapter => Boolean(chapter.summary)),
    indexVersion: BOOK_INDEX_VERSION,
    ...(fixture.wizardDraftBadge ? { wizardDraft: fixture.wizardDraftBadge } : {}),
  };
}

/**
 * Сколько ждать исчезновения заставки.
 *
 * Два режима сервера живут в `playwright.config.ts` (`E2E_SERVE`):
 *  - `dev` — панель Tests и локальный прогон по умолчанию: Vite собирает граф по
 *    требованию, но `server.warmup` в `vite.config.ts` тянет вход до первого
 *    запроса браузера, поэтому первый `page.goto('/')` больше не стоит ~85 с;
 *  - `preview` (`build + preview`) — быстрый и точный режим: загрузка ~1 с.
 *
 * Токен остаётся запасом для холодного dev-сервера без прогрева (ручной
 * `npm run dev` на пустом кэше). Потолок времени теста живёт не здесь, а в
 * общей фикстуре `e2e-tests/fixtures/app.ts` (`TEST_TIMEOUT_MS`) — личные
 * `test.describe.configure` в спеках запрещены (`scripts/check-tests.mjs`).
 */
export const BOOT_TIMEOUT_MS = 100_000;

/**
 * Открывает приложение и дожидается конца загрузки хранилища: пока идёт
 * `initStorage()` (чтение IndexedDB + одноразовый перенос), на экране заставка
 * `boot-splash`, а сторы ещё не импортированы.
 */
export async function gotoApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: BOOT_TIMEOUT_MS });
  // Шрифты грузятся асинхронно (Fontsource). Геометрические спеки меряют
  // переносы строк, и без ожидания раскладка считается по fallback-метрикам:
  // подсказка успевает «уехать» на вторую строку, хотя в реальном браузере
  // она стоит рядом. Ждём именно готовности шрифтов, а не «ещё немного».
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/**
 * Кладёт книгу и её запись в индексе книг в localStorage до загрузки приложения.
 *
 * Заодно заполняет **сессию вкладки** (`workspaceSession`): новый запуск теперь
 * начинается со списка книг, а рабочая зона открывается только по сессии. Сид
 * сессии и есть «пользователь уже работал с этой книгой» — так стеки остаются
 * теми же, что до появления восстановления рабочего места.
 */
export async function seedBook(page: Page, fixture: BookFixture): Promise<void> {
  const book = toStoredBook(fixture);
  const metadata = toStoredMetadata(fixture);

  // Всё, что тест создаёт, он же и убирает (`cleanupTouchedStorage`).
  registerStorageCleanup({
    bookIds: [book.id],
    localKeys: [bookKey(book.id), STORAGE_KEYS.booksIndex],
    sessionKeys: [STORAGE_KEYS.workspaceSession],
  });

  await page.addInitScript(
    ([bookStorageKey, indexStorageKey, sessionKey, bookJson, indexJson, sessionJson]) => {
      window.localStorage.setItem(bookStorageKey as string, bookJson as string);
      window.localStorage.setItem(indexStorageKey as string, indexJson as string);
      // Сессию заполняем только на первой загрузке: иначе перезагрузка страницы
      // откатывала бы рабочее место, которое приложение уже запомнило само.
      if (!window.sessionStorage.getItem(sessionKey as string)) {
        window.sessionStorage.setItem(sessionKey as string, sessionJson as string);
      }
    },
    [
      bookKey(book.id),
      STORAGE_KEYS.booksIndex,
      STORAGE_KEYS.workspaceSession,
      JSON.stringify(book),
      JSON.stringify([metadata]),
      JSON.stringify({ tab: 'workspace', bookId: book.id, chapterId: null }),
    ] as [string, string, string, string, string, string]
  );
}

/** Несколько книг за один сид: серия, цикл, общий канон. */
export async function seedBooks(page: Page, fixtures: BookFixture[]): Promise<void> {
  const books = fixtures.map(toStoredBook);
  const metadata = fixtures.map(toStoredMetadata);
  registerStorageCleanup({
    bookIds: books.map(book => book.id),
    localKeys: [...books.map(book => bookKey(book.id)), STORAGE_KEYS.booksIndex],
    sessionKeys: [STORAGE_KEYS.workspaceSession],
  });
  await page.addInitScript(
    ([indexStorageKey, sessionKey, booksJson, indexJson, sessionJson]) => {
      const entries = JSON.parse(booksJson as string) as Array<{ key: string; value: string }>;
      for (const entry of entries) window.localStorage.setItem(entry.key, entry.value);
      window.localStorage.setItem(indexStorageKey as string, indexJson as string);
      if (!window.sessionStorage.getItem(sessionKey as string)) {
        window.sessionStorage.setItem(sessionKey as string, sessionJson as string);
      }
    },
    [
      STORAGE_KEYS.booksIndex,
      STORAGE_KEYS.workspaceSession,
      JSON.stringify(books.map(book => ({ key: bookKey(book.id), value: JSON.stringify(book) }))),
      JSON.stringify(metadata),
      JSON.stringify({ tab: 'projects', bookId: books[0]?.id ?? null, chapterId: null }),
    ] as [string, string, string, string, string]
  );
}

/**
 * Удаляет legacy-записи конкретной книги из localStorage перед следующей
 * навигацией: так проверяется чтение из IndexedDB, но чужие ключи (настройки,
 * тема, библиотека) не страдают — `localStorage.clear()` здесь недопустим.
 */
export async function dropLegacyBookOnNextLoad(page: Page, bookId: string): Promise<void> {
  await page.addInitScript(
    ([bookStorageKey, indexStorageKey]) => {
      window.localStorage.removeItem(bookStorageKey as string);
      window.localStorage.removeItem(indexStorageKey as string);
    },
    [bookKey(bookId), STORAGE_KEYS.booksIndex] as [string, string]
  );
}
