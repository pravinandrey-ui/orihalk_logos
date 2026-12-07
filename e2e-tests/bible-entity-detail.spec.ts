import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Библия → панель описания сущности.
 *
 * Держит три свойства одной области, которые легко потерять по отдельности:
 *  - ширина панели та же, что в Библиотеке (416px от `lg`, 640px от `xl`) —
 *    каталог отвечает на один вопрос одинаково;
 *  - статус сущности виден **один раз** — бейджем строки; подстрока строки несёт
 *    только описание, панель статус не повторяет;
 *  - бейдж не перекрашивается на hover: он не контрол (у `default`/`secondary`
 *    нет `hover:bg-*`).
 */

const BOOK: BookFixture = {
  id: 'bible-entity-detail-book',
  title: 'Порт без команды',
  genre: 'Проза',
  synopsis: 'Книга для проверки панели описания Библии.',
  chapters: [
    {
      id: 'bed-ch-1',
      number: 1,
      title: 'Прибытие',
      plan: 'Корабль приходит пустым.',
      content: 'Корабль пришёл пустым.',
    },
  ],
  entities: {
    characters: [
      {
        id: 'bed-char-1',
        name: 'Эрвин Кросс',
        description: 'Навигатор в отставке.',
        status: 'active',
      },
      {
        id: 'bed-char-2',
        name: 'Марта',
        description: 'Смотрительница маяка.',
        status: 'deceased',
      },
    ],
    locations: [
      { id: 'bed-loc-1', name: 'Соляной порт', description: 'Порт на мысу.', status: 'active' },
    ],
    items: [],
    plotLines: [],
  },
};

test('панель описания Библии: ширина Библиотеки, один статус, без hover', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await expect(page.getByRole('heading', { name: /Библия мира книги/ })).toBeVisible();

  // Строка «Марты»: статус «Погиб» — единственный на всю область.
  const row = page.getByTestId('bible-entity-bed-char-2');
  await expect(row).toBeVisible();

  const badge = row.getByText('Погиб', { exact: true });
  const before = await badge.evaluate(element => getComputedStyle(element).backgroundColor);

  // Наведение открывает панель — и не должно менять фон бейджа.
  await row.hover();
  const detail = page.getByTestId('bible-entity-detail');
  await expect(detail).toContainText('Смотрительница маяка.');

  const after = await badge.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(after, 'фон бейджа статуса не меняется на hover').toBe(before);

  // Статус ровно один: подстрока строки — описание, панель — описание и лор.
  await expect(page.getByText('Погиб', { exact: true })).toHaveCount(1);

  // Ширина панели — формула Библиотеки (`CATALOG_DETAIL_WIDTH_WIDE`): на 1440
  // срабатывает ступень `xl` — 40rem, ровно вдвое больше прежних 288px.
  const box = await detail.boundingBox();
  expect(box, 'панель описания не найдена').not.toBeNull();
  expect(Math.round(box!.width), 'ширина панели описания').toBe(640);
});

test('панель терминов той же ширины, вид записи остаётся в строке', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    id: 'bible-entity-detail-terms',
    terms: [{ id: 'bed-term-1', term: 'АК', definition: 'Академический комитет', kind: 'abbr' }],
  });
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByRole('tab', { name: 'Термины' }).click();

  const row = page.getByTestId('glossary-row').first();
  await expect(row).toContainText('АК');
  await row.hover();

  const detail = page.getByTestId('glossary-detail');
  await expect(detail).toContainText('Академический комитет');
  // Вид записи и счётчик употреблений печатает строка, не панель.
  await expect(row).toContainText('сокращение');
  await expect(detail).not.toContainText('сокращение');
  await expect(detail).not.toContainText('в тексте');

  // Термины живут на той же ступени ширины, что Библия и Библиотека.
  const box = await detail.boundingBox();
  expect(box, 'панель термина не найдена').not.toBeNull();
  expect(Math.round(box!.width), 'ширина панели термина').toBe(640);
});
