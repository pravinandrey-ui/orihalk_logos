import { expect, test } from './fixtures/app';
import type { Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { makeBook, makeChapter } from '../src/test/factories';
import { BOOKS_BACKUP_FORMAT, BOOKS_BACKUP_VERSION } from '../src/utils/backupFormats';

/**
 * Импорт набора книг: совпадения с библиотекой и выбор стратегии.
 *
 * Аудит подтвердил: повторный импорт всегда создавал копии, а о совпадениях
 * молчал — автор не мог ни обновить книгу из файла, ни узнать, что в библиотеке
 * появились дубли. Теперь шаг «что нашли в файле» показывает совпадения и
 * спрашивает стратегию: «Обновить существующие» (по умолчанию при совпадениях)
 * или «Добавить копиями».
 *
 * Кейс проверяет именно развилку: файл с книгой, которая уже есть (тот же `id`),
 * показывает блок совпадений, стратегия переключается, импорт проходит.
 */

const BOOK: BookFixture = {
  id: 'books-collision-1',
  title: 'Тихая гавань',
  genre: 'Драма',
  synopsis: 'Рыбак возвращается в город, из которого уехал.',
  chapters: [
    {
      id: 'bc-ch-1',
      number: 1,
      title: 'Возвращение',
      content: 'Первый абзац главы.\n\nВторой абзац главы.',
    },
  ],
};

/** Конверт набора книг с той же книгой: `id` совпадает с книгой в библиотеке. */
const BOOKS_ENVELOPE = JSON.stringify({
  format: BOOKS_BACKUP_FORMAT,
  version: BOOKS_BACKUP_VERSION,
  exportedAt: Date.now(),
  books: [
    makeBook({
      id: BOOK.id,
      title: BOOK.title,
      chapters: [makeChapter({ number: 1, title: 'Возвращение', content: 'Текст из файла.' })],
    }),
  ],
});

const wizard = (page: Page) => page.getByRole('dialog', { name: 'Загрузить или сохранить' });

test('импорт набора книг показывает совпадение и применяет выбранную стратегию', async ({
  page,
}) => {
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Меню книги и настроек' }).click();
  await page.getByRole('menuitem', { name: 'Загрузить или сохранить…' }).click();
  await wizard(page).getByRole('button', { name: 'Загрузить рукопись', exact: true }).click();

  await wizard(page).getByRole('textbox').fill(BOOKS_ENVELOPE);
  await wizard(page).getByRole('button', { name: 'Проверить' }).click();

  // Совпадение по `id` видно до записи, и по умолчанию выбрано «Обновить».
  const collisions = wizard(page).getByTestId('books-import-collisions');
  await expect(collisions).toBeVisible();
  await expect(collisions.getByText('«Тихая гавань»')).toBeVisible();
  await expect(wizard(page).getByTestId('books-import-strategy-update')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  // Осознанный выбор «копиями»: ничего не затирается.
  await wizard(page).getByTestId('books-import-strategy-copy').click();
  await expect(wizard(page).getByTestId('books-import-strategy-copy')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await wizard(page).getByRole('button', { name: 'Применить импорт' }).click();
  await expect(wizard(page).getByText('Готово', { exact: false })).toBeVisible();
});
