import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS, bookKey } from '../src/utils/storageKeys';
import { chapterRecordKey } from '../src/utils/storage/recordKeys';
import {
  BookFixture,
  dropLegacyBookOnNextLoad,
  gotoApp,
  readIndexedDbKeys,
  readRecordValue,
  seedBook,
} from './fixtures/book';

/**
 * Долговременное хранилище: книги уезжают из localStorage в IndexedDB.
 *
 * Первый запуск переносит оставшиеся записи приложения («ключ → ключ»,
 * localStorage остаётся страховкой) и ставит флаг в самом хранилище. Со второго
 * запуска приложение читает IndexedDB, даже если localStorage пуст, — именно это
 * и проверяем, потому что в приложении все чтения синхронные и идут из in-memory
 * кэша, наполняемого драйвером на boot.
 */

const CHAPTER_TEXT = 'Первый абзац главы.\n\nВторой абзац главы.';

const BOOK: BookFixture = {
  id: 'storage-book-1',
  title: 'Стеклянный берег',
  genre: 'Мистический детектив',
  synopsis: 'Смотрительница маяка находит на берегу бутылку с чужим письмом.',
  chapters: [
    {
      id: 'storage-ch-1',
      number: 1,
      title: 'Бутылка',
      content: CHAPTER_TEXT,
    },
  ],
};

async function openProjects(page: Page): Promise<void> {
  // «Книги» — два разных элемента: вкладка шапки и фильтр списка книг. Вход в
  // раздел живёт в навигации, поэтому ищем там: после перезагрузки приложение
  // восстанавливает раздел «Книги», и поиск по всему окну стал бы неоднозначным.
  await page.getByTestId('app-tab-projects').click();
  await expect(page.getByRole('heading', { name: 'Мои книги и рассказы' })).toBeVisible();
}

test('переносит библиотеку из localStorage в IndexedDB', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openProjects(page);

  // Книга из прежнего хранилища на месте — перенос ничего не потерял.
  await expect(page.getByRole('heading', { name: BOOK.title })).toBeVisible();

  // Технические подробности спрятаны под раскрывашкой «Подробности хранилища».
  const storage = page.getByTestId('storage-status');
  await expect(storage).toContainText('Сохранность книги');
  await page.getByTestId('storage-details-toggle').click();
  await expect(storage).toContainText('IndexedDB');

  // Единицы — человеческие (Б/КБ/МБ/ГБ), а не «2663 КБ из 487357 МБ»:
  // единицу выбирает `formatBytes`, доля занятого — `formatPercent`.
  await expect(storage).toContainText(/Данные приложения: [\d,]+ (Б|КБ|МБ|ГБ|ТБ)/);
  await expect(storage).toContainText(/занято [\d,]+ %/);

  // Перенос идемпотентен флагом в самом хранилище — второго прогона не будет.
  const keys = await readIndexedDbKeys(page);
  expect(keys).toContain(STORAGE_KEYS.booksIndex);
  expect(keys).toContain(STORAGE_KEYS.storageMeta);
  // Монолитного документа больше нет: после первой записи книга живёт записями
  // (правка главы не переписывает весь документ). Удаление отложено очередью
  // записи, поэтому ждём, а не читаем один раз.
  await expect
    .poll(async () => (await readIndexedDbKeys(page)).includes(bookKey(BOOK.id)))
    .toBe(false);

  const shell = await readRecordValue(page, 'books', BOOK.id);
  expect(shell).toContain(BOOK.title);
  const chapter = await readRecordValue(page, 'chapters', chapterRecordKey(BOOK.id, 'storage-ch-1'));
  expect(chapter).toContain('Первый абзац главы.');
});

test('читает книги из IndexedDB на следующем запуске, когда localStorage пуст', async ({ page }) => {
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openProjects(page);
  await expect(page.getByRole('heading', { name: BOOK.title })).toBeVisible();

  // Второй запуск без legacy-записей книги: источником остаётся только IndexedDB.
  await dropLegacyBookOnNextLoad(page, BOOK.id);
  await gotoApp(page);
  await openProjects(page);

  await page.getByTestId('storage-details-toggle').click();
  await expect(page.getByTestId('storage-status')).toContainText('IndexedDB');
  await expect(page.getByRole('heading', { name: BOOK.title })).toBeVisible();

  // Производные признаки карточки пришли из индекса IndexedDB (документ книги
  // карточка не читает): число глав и объём в основном счётчике (авторские листы).
  await expect(page.getByText('1 глава', { exact: true })).toBeVisible();
  await expect(page.getByTestId(`project-volume-${BOOK.id}`)).toContainText('а.л.');
});
