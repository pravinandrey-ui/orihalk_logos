import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Локальное обогащение жанров из CSV (Детали → Библиотека → Жанры →
 * «Добавить жанр» → «загрузить из CSV/JSON»).
 *
 * Это путь без ИИ: таблицу с описанием и ориентирами можно загрузить файлом или
 * вставить текстом. Встроенный жанр получает правки в оверлее (бейдж «Обогащён»),
 * незнакомый — создаётся как свой. Отдельной кнопки в тулбаре больше нет: вход
 * один — из диалога создания жанра.
 */

const KNOWN_GENRE = 'Детектив';
const NEW_GENRE = 'Производственный роман';
const KNOWN_DESCRIPTION = 'Город, тело и тайна, к которой ведут улики.';

const CSV = [
  'genre,description,landmarks,family',
  `${KNOWN_GENRE},"${KNOWN_DESCRIPTION}",тело в первой главе; ложная развязка,Криминальная проза`,
  `${NEW_GENRE},Проверка локального импорта обогащения,смена на производстве; наставник,Прочее`,
].join('\n');

async function openLibraryGenres(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  await page.getByRole('button', { name: /^Жанры/ }).click();
  await expect(page.getByRole('tab', { name: 'Библиотека' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('library-genres-list')).toBeVisible({ timeout: 30_000 });
}

test('обогащает встроенный жанр из CSV и создаёт свой', async ({ page }) => {
  await openLibraryGenres(page);

  await page.getByTestId('library-genres-create').click();
  await page.getByTestId('library-genre-create-import').click();
  await expect(page.getByRole('heading', { name: 'Обогащение жанров (CSV/JSON)' })).toBeVisible();

  await page.getByTestId('genre-enrichment-text').fill(CSV);
  await expect(page.getByText('Будет обогащено: 2')).toBeVisible();

  await page.getByTestId('genre-enrichment-apply').click();
  await expect(page.getByText('Обогащено жанров: 2 (создано своих: 1)')).toBeVisible();

  // Встроенный жанр помечен бейджем обогащения и показывает новое описание.
  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(KNOWN_GENRE);
  const knownRow = page.getByTestId(`library-genre-${KNOWN_GENRE}`);
  await expect(knownRow).toBeVisible();
  await expect(knownRow.getByTestId(`library-genre-enriched-${KNOWN_GENRE}`)).toBeVisible();
  await expect(knownRow).toContainText(KNOWN_DESCRIPTION);

  // Незнакомый жанр создан как свой — его можно править и удалять отдельно.
  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(NEW_GENRE);
  const newRow = page.getByTestId(`library-genre-${NEW_GENRE}`);
  await expect(newRow).toBeVisible();
  await expect(newRow.getByText('Свой')).toBeVisible();
  await expect(newRow).toContainText('Проверка локального импорта обогащения');
});
