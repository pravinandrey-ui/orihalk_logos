import { test, expect } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';

test('доска сцен показывает готовность карточек', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    id: 'e2e-scene-board',
    title: 'Доска',
    genre: 'Мистический детектив',
    synopsis: 'Тест доски сцен.',
    chapters: [
      {
        id: 'board-ch-1',
        number: 1,
        title: 'Глава 1',
        plan: 'План.',
        content: 'Текст.',
        scenePlan: {
          goal: 'Получить копию.',
          obstacle: 'Страж.',
          turn: 'Печать поддельная.',
          decision: 'Рвать копию.',
          cost: 'Потерять доступ.',
        },
      },
      {
        id: 'board-ch-2',
        number: 2,
        title: 'Глава 2',
        plan: 'План.',
        content: 'Текст.',
        scenePlan: { goal: 'Цель.' },
      },
    ],
  });

  await gotoApp(page);
  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-scene-board').click();

  const dialog = page.getByTestId('scene-board-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('scene-board-row-1')).toContainText('готова');
  await expect(page.getByTestId('scene-board-row-2')).toContainText('не готова');
});
