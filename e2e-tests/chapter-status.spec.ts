import { expect, test } from './fixtures/app';
import { gotoApp, seedBook } from './fixtures/book';

/**
 * Статус главы в «Структуре» — про провенанс Библии, а не про число изменений мира.
 *
 * Пустой дифф Хранителя мира («изменений нет») — валидный успешный ответ, поэтому
 * глава с текстом и без изменений мира обязана показывать «Готово», а не вечное
 * «В процессе». Глава без текста остаётся «Черновиком».
 */
test('глава с обновлённой Библией показывает «Готово» без изменений мира', async ({ page }) => {
  // Подписи статусов видны в дереве только от breakpoint `xl`.
  await page.setViewportSize({ width: 1440, height: 900 });

  await seedBook(page, {
    id: 'chapter-status-book',
    title: 'Сухой берег',
    genre: 'Проза',
    synopsis: 'Повесть о рыбаках, которые перестали выходить в море.',
    chapters: [
      // Текст написан, `entitiesChanged` пуст (фикстура кладёт []), а `bibleUpdatedAt`
      // не старше текста — значит глава уже учтена в Библии.
      { id: 'cs-ch-1', number: 1, title: 'Утро', content: 'Лодки стоят у причала.' },
      { id: 'cs-ch-2', number: 2, title: 'Вечер', plan: 'Сцена без слов.' },
    ],
  });
  await gotoApp(page);

  const statuses = page.getByTestId('chapter-status');
  await expect(statuses).toHaveCount(2);

  await expect(statuses.nth(0)).toHaveAttribute('data-status', 'done');
  await expect(statuses.nth(0)).toContainText('Готово');

  await expect(statuses.nth(1)).toHaveAttribute('data-status', 'draft');
  await expect(statuses.nth(1)).toContainText('Черновик');
});
