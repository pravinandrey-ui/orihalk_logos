import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Жанры в Библиотеке — каталогом: фильтры сверху, строка слева, описание справа.
 *
 * Проверяем главное пользовательское поведение: свой жанр добавляется диалогом,
 * строка несёт **только опознание** записи (имя, бейджи, подсказку), действия —
 * в панели описания, а чекбокс выбора появляется только после «Выбрать» — до
 * этого массовых операций не существует.
 */

const CUSTOM_GENRE = 'Тестовый нуар';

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

test('добавляет свой жанр диалогом и показывает его строкой', async ({ page }) => {
  await openLibraryGenres(page);

  await page.getByTestId('library-genres-create').click();
  await expect(page.getByRole('heading', { name: 'Добавить жанр' })).toBeVisible();

  await page.getByTestId('library-genre-create-name').fill(CUSTOM_GENRE);
  await page.getByTestId('library-genre-create-submit').click();

  await expect(page.getByText(`Жанр «${CUSTOM_GENRE}» добавлен`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Добавить жанр' })).toHaveCount(0);

  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(CUSTOM_GENRE);
  const row = page.getByTestId(`library-genre-${CUSTOM_GENRE}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText('Свой');
  // Строка действий не несёт: она отвечает «что здесь есть».
  await expect(row.getByTestId(`library-genre-enrich-${CUSTOM_GENRE}`)).toHaveCount(0);

  // Панель описания открывается фокусом строки и говорит, что это за жанр.
  await page.getByTestId(`library-genre-row-${CUSTOM_GENRE}`).click();
  const detail = page.getByTestId('library-genre-detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(CUSTOM_GENRE);
  // Действия записи живут в панели — с подписью, а не иконкой 28×28 в строке.
  await expect(detail.getByTestId(`library-genre-enrich-${CUSTOM_GENRE}`)).toBeVisible();

  // Чекбоксов до «Выбрать» нет вовсе.
  await expect(page.getByTestId(`library-genre-select-${CUSTOM_GENRE}`)).toHaveCount(0);
  await expect(page.getByTestId('library-genres-bulk-bar')).toHaveCount(0);

  await page.getByTestId('library-genres-select-mode').click();
  await page.getByTestId(`library-genre-select-${CUSTOM_GENRE}`).check();
  await expect(page.getByTestId('library-genres-selected-count')).toHaveText('выбрано: 1');

  // «Готово» выходит из режима и очищает выбор: бары и чекбоксы исчезают.
  await page.getByTestId('library-genres-select-done').click();
  await expect(page.getByTestId('library-genres-bulk-bar')).toHaveCount(0);
  await expect(page.getByTestId(`library-genre-select-${CUSTOM_GENRE}`)).toHaveCount(0);
});
