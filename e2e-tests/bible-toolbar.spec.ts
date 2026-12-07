import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Библия мира: шапка и тулбар.
 *
 * Шапка держит одно действие («Сжать описания (ИИ)») — количества уже стоят в
 * сегментах-вкладках, поэтому пиллы «Персонажей: N» удалены. Верхняя строка
 * каждой вкладки — поиск, фильтр статуса и «Добавить» — одной высоты (`h-9`), а
 * быстрый фильтр по статусу есть у всех четырёх вкладок.
 */

const BOOK: BookFixture = {
  id: 'bible-toolbar-book',
  title: 'Порт без команды',
  genre: 'Проза',
  synopsis: 'Книга для проверки шапки и тулбара Библии мира.',
  // Канал книги — API: без ключа кнопка сжатия обязана объяснить причину.
  // Сжатие в чате (канал `external`) проверяет `bible-compaction-chat.spec.ts`.
  generationChannel: 'api',
  chapters: [
    {
      id: 'bible-ch-1',
      number: 1,
      title: 'Прибытие',
      plan: 'Корабль приходит пустым.',
      content: 'Корабль пришёл пустым.',
    },
  ],
  entities: {
    characters: [
      { id: 'char-1', name: 'Эрвин Кросс', description: 'Навигатор в отставке.', status: 'active' },
      { id: 'char-2', name: 'Марта', description: 'Смотрительница маяка.', status: 'active' },
    ],
    locations: [
      { id: 'loc-1', name: 'Соляной порт', description: 'Порт на мысу.', status: 'active' },
      { id: 'loc-2', name: 'Старый маяк', description: 'Маяк на скале.', status: 'destroyed' },
    ],
    items: [
      { id: 'item-1', name: 'Латунный ключ', description: 'Ключ от фонарной комнаты.', status: 'lost' },
    ],
    plotLines: [
      {
        id: 'plot-1',
        name: 'Исчезновение команды',
        description: 'Корабль вернулся без команды.',
        status: 'in_progress',
        importance: 'main',
      },
    ],
  },
};

test('шапка Библии: без пилл количеств, одно действие — сжатие описаний', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Ряд вкладок рендерится дважды (десктоп + мобильная полоса), поэтому сначала полоса.
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await expect(page.getByRole('heading', { name: /Библия мира книги/ })).toBeVisible();

  // Количества живут в сегментах-вкладках, а не в пиллах шапки.
  await expect(page.getByText(/Персонажей:/)).toHaveCount(0);
  await expect(page.getByText(/Локаций:/)).toHaveCount(0);
  await expect(page.getByText(/Предметов:/)).toHaveCount(0);
  await expect(page.getByText(/Линий:/)).toHaveCount(0);

  // Без ключа провайдера сжатие недоступно — и кнопка объясняет причину.
  const compact = page.getByTestId('bible-compaction-open');
  await expect(compact).toBeVisible();
  await expect(compact).toContainText('Сжать описания (ИИ)');
  await expect(compact).toBeDisabled();
  await expect(compact).toHaveAttribute('title', 'Нужен ключ провайдера в настройках API');
});

test('тулбар одной высоты на всех вкладках, фильтр статуса сужает список', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();

  const tabs = [
    { name: /^Персонажи/, search: 'Поиск по имени или описанию...', add: 'Добавить персонажа' },
    { name: /^Локации/, search: 'Поиск по названию или описанию локаций...', add: 'Добавить локацию' },
    { name: /^Предметы/, search: 'Поиск по названию или описанию предметов...', add: 'Добавить предмет' },
    { name: /^Сюжетные линии/, search: 'Поиск по названию сюжетных линий...', add: 'Добавить сюжетную линию' },
  ];

  for (const tab of tabs) {
    await page.getByRole('tab', { name: tab.name }).click();

    const field = page.getByPlaceholder(tab.search);
    const status = page.getByRole('combobox');
    const add = page.getByRole('button', { name: tab.add });

    // Поиск, фильтр и добавление — одна высота (`h-9` = 36px) и один вид.
    await expect(field).toBeVisible();
    await expect(status).toBeVisible();
    await expect(add).toBeVisible();

    const heights = await Promise.all(
      [field, status, add].map(async locator => (await locator.boundingBox())?.height ?? 0)
    );
    expect(heights).toEqual([36, 36, 36]);
    await expect(status).toContainText('Все статусы');
  }

  // Быстрый фильтр по статусу: у локаций он теперь тоже есть.
  await page.getByRole('tab', { name: /^Локации/ }).click();
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Разрушенные' }).click();

  await expect(page.getByText('Старый маяк')).toBeVisible();
  await expect(page.getByText('Соляной порт')).toHaveCount(0);
});
