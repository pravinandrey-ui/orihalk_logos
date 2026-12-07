import { expect, test } from './fixtures/app';
import { gotoApp } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Консоль Библиотеки не должна шуметь «Неизвестный жанр».
 *
 * Каноны полные: каждый жанр из `GENRE_ALIASES` сводится к себе, а приёмы
 * («Ирония», «Гротескная фантасмагория») через жанровую таблицу вовсе не
 * проходят. Поэтому открытие Библиотеки и сборка списка жанров не пишут ни
 * одного предупреждения `[genreAliases]`.
 */
test('открывает полки жанров без предупреждений о неизвестном жанре', async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on('console', message => {
    if (message.text().includes('[genreAliases]')) warnings.push(message.text());
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  await expect(page.getByRole('tab', { name: 'Библиотека' })).toHaveAttribute('aria-selected', 'true');
  // Под-вкладка «Жанры» — единственный источник предупреждений: список строится
  // из канонов и оверлея.
  await page.getByTestId('library-tab-count-genres').click();
  await expect(page.getByTestId('library-genres-list')).toBeVisible({ timeout: 30_000 });

  expect(warnings).toEqual([]);
});
