import { expect, test } from './fixtures/app';
import { type Locator } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Шапка, редактор главы и поля этапа — три правки, которые легко «съехать»
 * молча: высота шапки, центрирование колонки текста и выравнивание полей
 * карточки этапа.
 *
 * Проверяем геометрию, а не классы: тест падает и тогда, когда рейл `#` начал
 * перекрывать текст, и тогда, когда поле главы уехало вправо из-за рейла.
 */

const BOOK: BookFixture = {
  id: 'layout-book',
  title: 'Геометрия интерфейса',
  genre: 'Проза',
  synopsis: 'Книга для проверки раскладки шапки и редактора.',
  chapters: [
    {
      id: 'layout-ch-1',
      number: 1,
      title: 'Пролог',
      plan: '',
      content: 'Тихий вечер. Маяк включился сам.',
    },
  ],
};

/** Прямоугольник элемента: ошибка вместо `null`, чтобы тест падал понятно. */
async function rectOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  expect(box, 'элемент должен быть видим и иметь размеры').not.toBeNull();
  return box!;
}

/** Горизонтальный центр прямоугольника — геометрия центрирования шапки. */
const centerX = (box: { x: number; width: number }): number => box.x + box.width / 2;

/** Поля карточки этапа с ведущим слотом: «Агент», «Тип», «Режим». */
const LEAD_FIELDS = ['agent', 'kind', 'mode'] as const;

/**
 * Смещение ведущей иконки внутри своего поля этапа.
 *
 * Сравнивать абсолютный X нельзя: «Агент», «Тип» и «Режим» стоят в разных
 * колонках сетки. Выравнивание — это одинаковый ведущий слот внутри триггера,
 * поэтому подпись значения начинается с одной и той же точки у всех полей.
 */
async function leadIconOffsets(card: Locator): Promise<number[]> {
  const offsets: number[] = [];
  for (const field of LEAD_FIELDS) {
    const trigger = card.getByTestId(`stage-field-${field}`);
    const triggerBox = await trigger.boundingBox();
    const iconBox = await trigger.locator('svg').first().boundingBox();
    if (triggerBox && iconBox) offsets.push(iconBox.x - triggerBox.x);
  }
  return offsets;
}

test('шапка приложения — 48px и без статуса сохранения', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Ряд бренда и ряд вкладок — одна высота: шапка «выросла» на четверть меньше.
  expect((await rectOf(page.getByTestId('app-header'))).height).toBeLessThanOrEqual(49);
  expect((await rectOf(page.getByTestId('app-nav-desktop'))).height).toBeLessThanOrEqual(49);

  // Статус записи живёт в строке действий рабочей зоны, а не справа сверху.
  const header = page.getByTestId('app-header');
  await expect(header.getByText('Сохранено')).toHaveCount(0);
  await expect(page.getByTestId('chapter-indicator')).toContainText('Глава 1');
});

test('вкладки шапки по центру окна на любом десктопе, а не по остатку после левой группы', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  // Длинное название: `minmax(0, 1fr)` не даёт ему раздвинуть левую колонку
  // и сбить симметрию трёхколоночной сетки `1fr auto 1fr`.
  await seedBook(page, {
    ...BOOK,
    title: 'Очень длинное название книги для проверки симметрии шапки',
  });
  await gotoApp(page);

  for (const width of [1920, 1440, 1280]) {
    await page.setViewportSize({ width, height: 1080 });
    const viewportWidth = await page.evaluate(() => window.innerWidth);

    const header = await rectOf(page.getByTestId('app-header'));
    const nav = await rectOf(page.getByTestId('app-nav-desktop'));
    expect(header.height).toBeLessThanOrEqual(49);
    expect(nav.height).toBeLessThanOrEqual(49);
    expect(Math.abs(centerX(nav) - viewportWidth / 2)).toBeLessThanOrEqual(2);
  }

  // Классика визуально прежняя: бренд, название книги и профиль на месте.
  await expect(page.getByTestId('brand-name')).toBeVisible();
  await expect(page.getByTestId('header-book-title')).toBeVisible();
  await expect(page.getByTestId('header-profile-menu')).toBeVisible();
});

test('узкий десктоп: вкладки центрированы, шапка 48px, входы не перекрываются', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const viewportWidth = await page.evaluate(() => window.innerWidth);
  const header = await rectOf(page.getByTestId('app-header'));
  const nav = await rectOf(page.getByTestId('app-nav-desktop'));
  expect(header.height).toBeLessThanOrEqual(49);
  expect(Math.abs(centerX(nav) - viewportWidth / 2)).toBeLessThanOrEqual(2);

  // На 1024px дерево глав приезжает листом — кнопка входа обязательна.
  await expect(page.getByTestId('header-chapters')).toBeVisible();
  await expect(page.getByTestId('brand-mark')).toBeVisible();
  // Подпись бренда уступает место вкладкам, а выбор книги остаётся видимым:
  // иначе на 1024–1279 сменить книгу можно было бы только через «Книги».
  await expect(page.getByTestId('brand-name')).toBeHidden();
  await expect(page.getByTestId('header-book-title')).toBeVisible();
  const profile = await rectOf(page.getByTestId('header-profile-menu'));
  expect(profile.x + profile.width).toBeLessThanOrEqual(viewportWidth + 1);
});

test('семантические токены: «Глубина» перекрашивает шапку и вкладки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const header = page.getByTestId('app-header');
  const nav = page.getByTestId('app-nav-desktop');
  const activeTab = nav.getByTestId('app-tab-workspace');
  const styleOf = (locator: Locator, property: 'backgroundColor' | 'borderBottomColor' | 'color') =>
    locator.evaluate((el, prop) => getComputedStyle(el)[prop], property);

  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'classic');
  const classicBg = await styleOf(header, 'backgroundColor');
  const classicBorder = await styleOf(header, 'borderBottomColor');
  const classicText = await styleOf(activeTab, 'color');
  const classicNav = await rectOf(nav);

  // Тема выбирается в «Настройки → Вид и чтение»; меню профиля ведёт туда ссылкой.
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-interface').click();
  await page
    .getByTestId('appearance-theme')
    .getByRole('button', { name: /Глубина/ })
    .click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'depth');

  // Фон, граница и текст вкладок берутся из токенов — «Глубина» меняет все три.
  expect(await styleOf(header, 'backgroundColor')).not.toBe(classicBg);
  expect(await styleOf(header, 'borderBottomColor')).not.toBe(classicBorder);
  expect(await styleOf(activeTab, 'color')).not.toBe(classicText);

  // Раскладка от смены материала не зависит.
  expect(Math.abs(centerX(await rectOf(nav)) - centerX(classicNav))).toBeLessThanOrEqual(2);
  expect((await rectOf(header)).height).toBeLessThanOrEqual(49);
});

test('колонка текста занимает свободное место, инструменты — в верхней строке', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const row = await rectOf(page.getByTestId('chapter-editor-row'));
  const column = await rectOf(page.getByTestId('chapter-editor-column'));
  const bar = await rectOf(page.getByTestId('action-bar'));
  const toolbar = await rectOf(page.getByTestId('format-toolbar'));
  const field = await rectOf(page.getByTestId('chapter-title-field'));

  // Колонка занимает всю свободную ширину редакторской области — без мёртвых полей.
  expect(Math.abs(column.width - row.width)).toBeLessThanOrEqual(2);
  await expect(page.getByTestId('format-rail')).toHaveCount(0);

  // На широком экране инструменты правки встроены в верхнюю строку действий.
  await expect(page.getByTestId('action-bar-editor-tools')).toBeVisible();
  await expect(page.getByTestId('format-toolbar')).toHaveAttribute('data-variant', 'bar');
  expect(Math.abs(toolbar.y - bar.y)).toBeLessThan(40);
  expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(field.y + 1);
});

test('колонка текста адаптивная на широком экране, рамка невидима в покое и проявляется при фокусе', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // На широком экране колонка растягивается на свободное место, а не упирается в 1100px.
  const columnLocator = page.getByTestId('chapter-editor-column');
  expect(await columnLocator.evaluate(el => getComputedStyle(el).maxWidth)).toBe('none');
  const row = await rectOf(page.getByTestId('chapter-editor-row'));
  const column = await rectOf(columnLocator);
  expect(Math.abs(column.width - row.width)).toBeLessThanOrEqual(1);
  expect(column.width).toBeGreaterThan(1100);

  // В покое границы нет: поле читается как страница, а не как форма.
  const frame = page.getByTestId('chapter-text-frame');
  const restBorder = await frame.evaluate(el => getComputedStyle(el).borderTopColor);
  expect(restBorder).toBe('rgba(0, 0, 0, 0)');

  // Фокус внутри — граница проявляется (тот же тон, что у рейла `#`).
  await page.getByTestId('chapter-rich-editor').click();
  await expect
    .poll(() => frame.evaluate(el => getComputedStyle(el).borderTopColor))
    .not.toBe(restBorder);

  // Рамка выходит за текст отрицательными полями, поэтому первая строка
  // остаётся выровненной по названию главы.
  const field = await rectOf(page.getByTestId('chapter-title-field'));
  expect(Math.abs(field.x - column.x - 32)).toBeLessThanOrEqual(1);
});

test('поля этапа начинаются с одной точки и не съезжают при смене агента', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await page.getByRole('tab', { name: 'Сценарии работы' }).click();
  await expect(page.getByRole('tab', { name: 'Сценарии работы' })).toHaveAttribute('aria-selected', 'true');

  // Встроенный пресет только для чтения: поля правятся в копии, поэтому
  // сначала создаём её — иначе селект агента законно недоступен.
  await page.getByTestId('pipelines-copy-builtin').click();

  // Точный id этапа: префиксный локатор ловил и `pipeline-stage-estimate-…`.
  const card = page.getByTestId('pipeline-stage-plan');
  await expect(card).toBeVisible();

  // Агент / Тип / Режим: ведущий слот у всех один и тот же.
  const before = await leadIconOffsets(card);
  expect(before.length).toBe(LEAD_FIELDS.length);
  expect(Math.max(...before) - Math.min(...before)).toBeLessThanOrEqual(1);

  // Смена агента не сдвигает подпись: выравнивание задаёт слот, а не текст.
  await card.getByTestId('stage-field-agent').click();
  await page.getByRole('option').nth(1).click();

  const after = await leadIconOffsets(card);
  expect(after.length).toBe(LEAD_FIELDS.length);
  expect(Math.max(...after) - Math.min(...after)).toBeLessThanOrEqual(1);
});

test('полоса прокрутки главы — индикатор снаружи рамки, а не внутри поля', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });

  // Длинная глава: без переполнения индикатор не рендерится вовсе.
  const longChapter = Array.from(
    { length: 120 },
    (_, index) => `Абзац ${index + 1}. Маяк мигнул и погас, и море ответило тишиной.`
  ).join('\n\n');
  await seedBook(page, {
    ...BOOK,
    id: 'layout-scroll-book',
    chapters: [
      {
        id: 'layout-scroll-ch-1',
        number: 1,
        title: 'Пролог',
        plan: '',
        content: longChapter,
      },
    ],
  });
  await gotoApp(page);

  const frame = page.getByTestId('chapter-text-frame');
  const indicator = page.getByTestId('editor-scroll-indicator');
  await expect(indicator).toBeVisible();

  // Родная полоса больше не занимает ширину поля (`scrollbar-none`): текст не
  // съезжает вправо на ширину полосы.
  const editor = page.getByTestId('chapter-rich-editor');
  const gutter = await editor.evaluate(el => el.offsetWidth - el.clientWidth);
  expect(gutter).toBe(0);

  // Появляется при наведении и не перехватывает события: прокрутка — по тексту.
  await editor.hover();
  await expect(indicator).toHaveAttribute('data-visible', 'true');
  await expect(indicator).toHaveCSS('pointer-events', 'none');

  // Индикатор живёт в отступе панели: правее рамки поля, а не внутри неё.
  const frameBox = await rectOf(frame);
  const indicatorBox = await rectOf(indicator);
  expect(indicatorBox.x).toBeGreaterThanOrEqual(frameBox.x + frameBox.width);
});
