import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Массовые операции и представления в Библиотеке (Детали → Библиотека → Жанры).
 *
 * Правки живут в локальном оверлее: пачка операций записывается одним
 * `applyOverlay`, поэтому «Отменить» возвращает весь выбор сразу — в том числе
 * случайно скрытый встроенный жанр. Выбранное представление (поиск, фильтр,
 * сортировка, «только изменённые») сохраняется в хранилище и переживает
 * перезапуск приложения.
 *
 * Чекбоксов по умолчанию нет: массовые операции начинаются с «Выбрать», а «Готово»
 * выходит из режима и очищает выбор. Это цена одного лишнего клика; выигрыш —
 * плотный список, где клик по строке читает запись, а не отмечает её.
 */

/** Встроенный жанр справочника — правится через оверлей, а не удаляется из базы. */
const GENRE = 'Детектив';

/**
 * `expectList: false` — для случаев, когда список пуст по замыслу (включённое
 * представление «только изменённые» без правок показывает «Ничего не найдено»):
 * тогда контейнера `library-genres-list` в DOM нет и ждать его нельзя.
 */
async function openLibraryGenres(
  page: Page,
  { expectList = true }: { expectList?: boolean } = {}
): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  // Вкладку берём из шапки: в дереве глав есть кнопка «Детали главы».
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  await expect(page.getByRole('tab', { name: 'Библиотека' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: /^Жанры/ }).click();
  if (expectList) {
    await expect(page.getByTestId('library-genres-list')).toBeVisible({ timeout: 30_000 });
  }
}

test('скрывает выбранные жанры пачкой и откатывает это одной кнопкой', async ({ page }) => {
  await openLibraryGenres(page);

  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(GENRE);
  const row = page.getByTestId(`library-genre-${GENRE}`);
  await expect(row).toBeVisible();

  // Массовые операции начинаются с режима выбора: до него бара и чекбоксов нет.
  await expect(page.getByTestId('library-genres-bulk-bar')).toHaveCount(0);
  await expect(page.getByTestId(`library-genre-select-${GENRE}`)).toHaveCount(0);

  await page.getByTestId('library-genres-select-mode').click();
  await page.getByTestId(`library-genre-select-${GENRE}`).check();
  await expect(page.getByTestId('library-genres-selected-count')).toHaveText('выбрано: 1');

  const bulkBar = page.getByTestId('library-genres-bulk-bar');
  await bulkBar.getByRole('button', { name: 'Скрыть', exact: true }).click();

  await expect(page.getByText('Скрыто: 1')).toBeVisible();

  // Выход из режима убирает бар и чекбоксы — выбор не переживает «Готово».
  await page.getByTestId('library-genres-select-done').click();
  await expect(page.getByTestId('library-genres-bulk-bar')).toHaveCount(0);
  await expect(page.getByTestId(`library-genre-select-${GENRE}`)).toHaveCount(0);

  // Скрытый жанр остаётся в списке и возвращается точечной кнопкой — иначе его
  // нельзя было бы вернуть обратно. Кнопка живёт в панели описания: строка несёт
  // только опознание записи, поэтому сначала фокус строки.
  await page.getByTestId(`library-genre-row-${GENRE}`).click();
  const detail = page.getByTestId('library-genre-detail');
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Показать' })).toBeVisible();

  // Одна кнопка откатывает всю пачку: возвращается и запись, и её видимость.
  await page.getByTestId('library-undo').click();
  await expect(page.getByText('Последняя правка отменена')).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Скрыть' })).toBeVisible();
});

test('«Выбрать все» в режиме выбора покрывает найденное поиском', async ({ page }) => {
  await openLibraryGenres(page);

  await page.getByPlaceholder('Поиск по жанру, описанию, ориентиру').fill(GENRE);
  // Поиск матчит не только имя, но и описание/ориентиры, поэтому «найдено» может
  // быть больше одной записи. Ждём, что фильтр применился (список сузился), и
  // читаем фактическое число видимых строк.
  const summary = page.getByTestId('library-genres-summary');
  await expect
    .poll(async () => {
      const match = ((await summary.textContent()) ?? '').match(/Показано (\d+) из (\d+)/);
      return match ? Number(match[1]) < Number(match[2]) : false;
    })
    .toBe(true);
  const visibleCount = Number(
    ((await summary.textContent()) ?? '').match(/Показано (\d+) из/)?.[1] ?? 0
  );
  expect(visibleCount).toBeGreaterThan(0);

  await page.getByTestId('library-genres-select-mode').click();
  await page.getByTestId('library-genres-select-all').click();

  // «Выбрать все» покрывает ровно найденное поиском, и целевая строка отмечена.
  await expect(page.getByTestId('library-genres-selected-count')).toHaveText(
    `выбрано: ${visibleCount}`
  );
  await expect(page.getByTestId(`library-genre-select-${GENRE}`)).toBeChecked();
});

test('сохраняет представление «только изменённые» между запусками', async ({ page }) => {
  await openLibraryGenres(page);

  const toggle = page.getByTestId('library-genres-only-changed');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // В оверлее ещё нет ни своих, ни обогащённых и ни скрытых жанров.
  await expect(page.getByTestId('library-genres-empty')).toBeVisible();

  // Второй запуск: представление восстановлено, поэтому список пуст — ждём только
  // саму вкладку и проверяем сохранённый переключатель.
  await openLibraryGenres(page, { expectList: false });

  await expect(page.getByTestId('library-genres-only-changed')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
});
