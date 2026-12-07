import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * «Полностью бесплатный» пресет обещает ровно одно: ни один этап не тратит ключ
 * API. Раньше JSON-агенты в нём просто отключались (скрытый вызов API оставался
 * за «Миром»), теперь все восемь этапов идут во внешнем чате и стоят так, что
 * «Мир» — последний: Библия обновляется уже по финальному тексту.
 */
const BOOK = {
  id: 'book-free-preset',
  title: 'Пепельная верста',
  genre: 'Проза',
  synopsis: 'Переплётчик дописывает книгу за умершего автора.',
  chapters: [
    {
      id: 'chapter-1',
      number: 1,
      title: 'Глава 1: Переплёт',
      plan: 'Пролог: мастер берёт последний заказ.',
      content: 'Клей пах миндалём, а заказчик не пришёл.',
    },
  ],
};

test('бесплатный пресет ведёт все этапы в чат и ставит «Мир» последним', async ({ page }) => {
  await seedBook(page, BOOK);
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();

  // Пресет выбирается в левой колонке: карточка показывает охват этапов и
  // внешнего чата — включая ноль (у API-пресета он печатается так же).
  await page.getByTestId('pipeline-preset-free').click();
  await expect(page.getByText('8 этапов · внешний чат: 8')).toBeVisible();
  await expect(
    page.getByText('Все восемь этапов вручную в бесплатном чате, ключ API не нужен')
  ).toBeVisible();

  // Порядок этапов читается самими карточками, а не подписью в подвале: «Мир»
  // замыкает цепочку, поэтому последний шаг назван «Этап 8 из 8: Мир».
  await expect(page.getByRole('group', { name: 'Этап 8 из 8: Мир' })).toBeVisible();

  // Назначение книги делает пресет активным: «Мир» уходит в бесплатный чат.
  await page.getByRole('button', { name: 'Назначить книге' }).click();
  await expect(page.getByTestId('pipelines-world-channel')).toBeVisible();
});
