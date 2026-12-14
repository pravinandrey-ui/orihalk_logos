import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

/**
 * Название главы — в центре зоны редактора, статус сохранения — в строке действий.
 *
 * Раньше название жило в строке-заголовке редактора вместе со степпером и
 * статусом. Теперь это содержание: заголовок `text-2xl` по центру колонки
 * `max-w-3xl`, он же виден в зен-режиме. Нормализация — на blur единственным
 * нормализатором (`normalizeChapterTitle`): длинное название сокращается до 7
 * слов и сразу видно в дереве глав.
 *
 * Статус сохранения — иконка (`Save`/вращающийся `Loader2`) в слоте `h-6 w-6`:
 * состояния разной ширины раньше сдвигали чипсы пайплайна. Тексты остались в
 * `aria-label`/`title`, а тест читает `data-save-state`.
 */

const BOOK: BookFixture = {
  id: 'chapter-title-book',
  title: 'Название главы',
  genre: 'Фэнтези',
  synopsis: 'Книга для проверки инлайн-названия и статуса сохранения.',
  chapters: [
    {
      id: 'ct-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
    },
  ],
};

/** Восемь слов: нормализатор оставляет первые семь. */
const LONG_TITLE = 'Тень над городом и тихий дождь в окне';
const NORMALIZED_TITLE = 'Тень над городом и тихий дождь в';

test('текст главы сохраняется автоматически, название правится по центру', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Спека про название и статус сохранения: работаем в режиме «разметка видна»,
  // где поле — обычный textarea (WYSIWYG проверяется отдельной спекой).
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Статус сохранения — иконка в слоте фиксированного размера: текста нет,
  // поэтому строка действий не дёргается на 12px при смене состояния.
  const indicator = page.getByTestId('chapter-indicator');
  const status = indicator.getByRole('status');
  await expect(status).toHaveAttribute('data-save-state', 'saved');
  await expect(status).toHaveAttribute('title', 'Сохранено');
  const slot = await status.boundingBox();
  expect(slot?.width).toBe(24);
  expect(slot?.height).toBe(24);

  await page.getByPlaceholder(/Начните писать текст главы/).fill('Первая строка главы.');
  // Сохранение может уложиться в один кадр: промежуточный `saving` — не
  // контракт, контракт — текст записан и индикатор вернулся в `saved`.
  await expect(status).toHaveAttribute('data-save-state', 'saved');

  const titleField = page.getByTestId('chapter-title-field');
  await expect(titleField).toHaveValue('Пролог');

  await titleField.fill(LONG_TITLE);
  await titleField.blur();

  // Нормализация случилась на blur: поле и дерево глав показывают одно и то же.
  await expect(titleField).toHaveValue(NORMALIZED_TITLE);
  await expect(page.getByText(NORMALIZED_TITLE).first()).toBeVisible();
});

test('у названия главы одна рамка: фокус не рисует второе кольцо', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const titleField = page.getByTestId('chapter-title-field');
  const restBorder = await titleField.evaluate(el => getComputedStyle(el).borderTopColor);

  // Клик по названию — тот самый сценарий из отчёта: рамка есть, кольца нет.
  await titleField.click();
  await expect(titleField).toBeFocused();

  // Кольцо `ring-2` рисуется нулевым по размеру только при `ring-0`: у любого
  // видимого кольца в `box-shadow` появился бы ненулевой радиус или разброс.
  // Сравнивать строки целиком нельзя — цвет у нулевого кольца свой.
  const shadow = await titleField.evaluate(el => getComputedStyle(el).boxShadow);
  const radii = (shadow.match(/-?\d*\.?\d+px/g) ?? []).map(value => Number.parseFloat(value));
  expect(radii.every(value => value === 0)).toBe(true);

  // И это не «нет фокуса вовсе»: единственный контур — рамка, она проявляется
  // (переход цвета, поэтому ждём значения, а не одного кадра).
  await expect
    .poll(() => titleField.evaluate(el => getComputedStyle(el).borderTopColor))
    .not.toBe(restBorder);
});

test('название главы видно в режиме фокусировки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup', railCollapsed: false });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Режим фокусировки' }).click();

  // Строка действий — хром, в зене её нет; название — содержание, остаётся.
  await expect(page.getByTestId('action-bar')).toHaveCount(0);
  await expect(page.getByTestId('chapter-title-field')).toHaveValue('Пролог');
});
