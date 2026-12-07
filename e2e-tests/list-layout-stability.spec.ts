import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Страж «дёрганья» списков с панелью описания.
 *
 * Причина, которую держит тест: высота блока зависела от содержимого панели, а
 * полоса прокрутки занимала ширину только когда появлялась. Из-за этого при
 * наведении на разные строки менялись и высота страницы, и ширина списка — список
 * «прыгал» под курсором.
 *
 * Лечение: одна ступень высоты у списка и панели (`heightClass`), своя прокрутка
 * панели и `scrollbar-gutter: stable`. Тест меряет обе величины до и после
 * наведения на три разные строки — это и есть исходный симптом.
 */

const BOOK: BookFixture = {
  id: 'list-layout-book',
  title: 'Тихие числа',
  genre: 'Проза',
  synopsis: 'Книга для замера стабильности раскладки.',
  chapters: [{ id: 'll-ch-1', number: 1, title: 'Пролог', plan: '', content: 'Текст главы.' }],
  entities: {
    characters: [
      {
        id: 'll-char-1',
        name: 'Аня',
        description: 'Короткое описание.',
        status: 'active',
      },
      {
        id: 'll-char-2',
        name: 'Борис',
        description:
          'Длинное описание, которое в панели занимает несколько строк и раньше растягивало блок: ' +
          'служба, привычки, семья, давняя ссора и обещание, которое он не выполнил. '.repeat(3),
        status: 'active',
      },
      {
        id: 'll-char-3',
        name: 'Вера',
        description: 'Ещё одно описание средней длины — для третьего наведения.',
        status: 'deceased',
      },
    ],
    locations: [
      { id: 'll-loc-1', name: 'Порт', description: 'Порт на мысу.', status: 'active' },
    ],
    items: [],
    plotLines: [],
  },
};

/** Документ и список целиком: высота страницы и ширина списка. */
async function measure(page: import('@playwright/test').Page, listTestId: string) {
  const list = page.getByTestId(listTestId);
  const box = await list.boundingBox();
  const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  return { width: Math.round(box?.width ?? 0), scrollHeight };
}

test('наведение строк Библии не меняет высоту страницы и ширину списка', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await expect(page.getByTestId('bible-entity-list')).toBeVisible();

  const before = await measure(page, 'bible-entity-list');

  for (const id of ['ll-char-1', 'll-char-2', 'll-char-3']) {
    await page.getByTestId(`bible-entity-${id}`).hover();
    // Панель открылась — значит наведение отработало.
    await expect(page.getByTestId('bible-entity-detail')).toBeVisible();
    const now = await measure(page, 'bible-entity-list');
    expect(now.scrollHeight, `высота страницы после наведения на ${id}`).toBe(before.scrollHeight);
    expect(now.width, `ширина списка после наведения на ${id}`).toBe(before.width);
  }
});

test('наведение строк Библиотеки не меняет высоту страницы и ширину списка', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Библиотека' }).click();
  await page.getByRole('button', { name: /^Жанры/ }).click();
  await expect(page.getByTestId('library-genres-list')).toBeVisible({ timeout: 30_000 });

  const before = await measure(page, 'library-genres-list');

  const rows = page.locator('[data-testid^="library-genre-row-"]');
  const count = await rows.count();
  expect(count, 'в списке жанров есть строки').toBeGreaterThan(2);

  for (let index = 0; index < 3; index += 1) {
    await rows.nth(index).hover();
    await expect(page.getByTestId('library-genre-detail')).toBeVisible();
    const now = await measure(page, 'library-genres-list');
    expect(now.scrollHeight, `высота страницы после наведения на строку ${index}`).toBe(
      before.scrollHeight
    );
    expect(now.width, `ширина списка после наведения на строку ${index}`).toBe(before.width);
  }
});
