import { expect, type Page } from '@playwright/test';
import type { BookFixture } from './book';

/**
 * Данные и замеры мобильного слоя: телефон получает отдельную раскладку,
 * десктоп — нет.
 *
 * Вынесено из `mobile-layout.spec.ts`, потому что книга-фикстура и проверка
 * горизонтального скролла — не сценарий, а условие сценария. Спека читается как
 * список инвариантов, а не как «сначала сто строк данных».
 */

export const BOOK: BookFixture = {
  id: 'mobile-layout-book',
  title: 'Тишина над маяком',
  genre: 'Проза',
  synopsis: 'Книга для проверки телефонной раскладки.',
  chapters: [
    {
      id: 'mobile-layout-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Тихий вечер. Маяк включился сам.',
    },
    {
      id: 'mobile-layout-ch-2',
      number: 2,
      title: 'Второй вечер',
      plan: '',
      content: '',
    },
  ],
};

/** Длинная глава: одна и та же книга нужна и телефону, и десктопу. */
export const LONG_BOOK: BookFixture = {
  ...BOOK,
  id: 'mobile-layout-long-book',
  chapters: [
    {
      id: 'mobile-layout-long-ch-1',
      number: 1,
      title: 'Длинная глава',
      plan: 'Длинный текст.',
      content: Array.from({ length: 60 }, (_, index) => `Абзац ${index + 1}. Маяк светил ровно.`).join(
        '\n\n'
      ),
    },
  ],
};

/** Ширина страницы не выходит за вьюпорт: иначе телефон «гуляет» вбок. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow, `горизонтальный скролл страницы: +${overflow}px`).toBeLessThanOrEqual(1);
}
