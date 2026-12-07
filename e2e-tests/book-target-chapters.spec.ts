import { expect, test } from './fixtures/app';
import { gotoApp, readRecordValue, seedBook, type BookFixture } from './fixtures/book';

/**
 * Целевое число глав в дереве: «N из M» у корня книги.
 *
 * Ориентир раньше правился только в «… → Стиль и объём → Целевое количество
 * глав», поэтому книга с целью 3 главы и 21 фактической выглядела нормой. Теперь
 * расхождение видно сразу, а клик по бейджу открывает инлайн-инпут — с единственным
 * путём записи `updateGenerationConfig`.
 */

const BOOK_ID = 'target-chapters-e2e-book';

/** Пять глав при цели в три: факт больше цели — предупреждение. */
const BOOK: BookFixture = {
  id: BOOK_ID,
  title: 'Цель и факт',
  genre: 'Проза',
  synopsis: 'Книга для проверки целевого числа глав.',
  targetChapterCount: 3,
  chapters: [
    { id: 'tc-ch-1', number: 1, title: 'Первая', plan: '', content: 'Текст.' },
    { id: 'tc-ch-2', number: 2, title: 'Вторая', plan: '' },
    { id: 'tc-ch-3', number: 3, title: 'Третья', plan: '' },
    { id: 'tc-ch-4', number: 4, title: 'Четвёртая', plan: '' },
    { id: 'tc-ch-5', number: 5, title: 'Пятая', plan: '' },
  ],
};

test('бейдж показывает «факт из цели» и подсвечен, когда факт больше цели', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const badge = page.getByTestId('book-target-chapters');
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText('5 из 3');
  // Тон `warning`: это же число читают «ЦЕЛЕВЫЕ ОРИЕНТИРЫ» и `finaleControl`.
  await expect(badge).toHaveClass(/warning/);
  await expect(badge).toHaveAttribute(
    'title',
    'Цель книги меньше числа глав: обновите ориентир или финал'
  );
});

test('клик по бейджу правит цель через инлайн-инпут без схлопывания дерева', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tree = page.getByTestId('chapter-tree');
  await expect(tree.getByTestId('chapter-tree-add')).toBeVisible();

  await page.getByTestId('book-target-chapters').click();
  const input = page.getByTestId('book-target-chapters-input');
  await expect(input).toBeVisible();
  await expect(input).toHaveValue('3');

  // Дерево не схлопнулось: строка корня всё ещё показывает главы.
  await expect(page.locator('[data-chip-id]').first()).toBeVisible();

  await input.fill('6');
  await input.press('Enter');

  const badge = page.getByTestId('book-target-chapters');
  await expect(badge).toHaveText('5 из 6');
  // Факт меньше цели — тон «спокойный».
  await expect(badge).not.toHaveClass(/warning/);

  // Единственный путь записи: `generationConfig.targetChapterCount` в книге.
  await expect
    .poll(() => readRecordValue(page, 'books', BOOK_ID), { timeout: 10_000 })
    .toContain('"targetChapterCount":6');
});

test('Esc отменяет правку цели', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('book-target-chapters').click();
  const input = page.getByTestId('book-target-chapters-input');
  await input.fill('9');
  await input.press('Escape');

  await expect(page.getByTestId('book-target-chapters')).toHaveText('5 из 3');
});
