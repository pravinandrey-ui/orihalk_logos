import { expect, test } from './fixtures/app';
import { gotoApp, readRecordValue, seedBook, type BookFixture } from './fixtures/book';

/**
 * Жанр книги — **проекция** выбора жанровых ориентиров (`BookBible` → «Стиль
 * книги»), а не самостоятельное поле.
 *
 * Два обещания правила (`utils/bookStyleGenres.ts`):
 *
 *  - сняли последний жанр — `book.genre` пуст, а не «остался прежним» (раньше
 *    жанр нельзя было снять вовсе);
 *  - остальной конфиг стиля переживает клик по жанру: `updateBookStyle`
 *    заменяет конфиг целиком, поэтому базой обязан идти существующий.
 */

const BOOK: BookFixture = {
  id: 'bible-genre-book',
  title: 'Тихая гавань',
  genre: 'Детектив',
  synopsis: 'Книга для проверки жанровых ориентиров в Библии.',
  styleConfig: {
    selectedGenres: ['Детектив'],
    selectedAuthors: [],
    styleRules: ['Короткие абзацы'],
    customToneInstructions: 'Сухо и по делу',
  },
  chapters: [
    {
      id: 'bible-genre-ch-1',
      number: 1,
      title: 'Пролог',
      plan: '',
      content: 'Порт спал под дождём.',
    },
  ],
};

test('снятие последнего жанра очищает genre, а правила стиля остаются', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByRole('tab', { name: /^Стиль книги/ }).click();

  const chip = page.getByTestId('genre-chip-Детектив');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');

  // Снимаем единственный жанр: выбор пуст, и жанр книги следует за ним.
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Выбрано: 0')).toBeVisible();

  await expect
    .poll(() => readRecordValue(page, 'books', BOOK.id), { timeout: 10_000 })
    .toContain('"genre":""');

  // Индивидуальные акценты языка — часть конфига, а не жанра: клик их не стирает.
  await expect(page.getByText('Сухо и по делу')).toBeVisible();

  // Обратный ход: жанр снова появляется, правила и акценты на месте.
  await page.getByTestId('genre-chip-Хоррор').click();
  await expect
    .poll(() => readRecordValue(page, 'books', BOOK.id), { timeout: 10_000 })
    .toContain('Короткие абзацы');
  await expect
    .poll(() => readRecordValue(page, 'books', BOOK.id), { timeout: 10_000 })
    .toContain('"genre":"Хоррор"');
});
