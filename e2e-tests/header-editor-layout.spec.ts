import { expect, test } from './fixtures/app';
import { type Locator } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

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
  await enableExpertMode(page);
  await gotoApp(page);

  // Ряд бренда и ряд вкладок — одна высота: шапка «выросла» на четверть меньше.
  expect((await rectOf(page.getByTestId('app-header'))).height).toBeLessThanOrEqual(49);
  expect((await rectOf(page.getByTestId('app-nav-desktop'))).height).toBeLessThanOrEqual(49);

  // Статус записи живёт в строке действий рабочей зоны, а не справа сверху.
  const header = page.getByTestId('app-header');
  await expect(header.getByText('Сохранено')).toHaveCount(0);
  await expect(page.getByTestId('chapter-indicator')).toContainText('Глава 1');
});

test('поле главы по центру панели, рейл `#` — слева и не перекрывает текст', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  const row = await rectOf(page.getByTestId('chapter-editor-row'));
  const field = await rectOf(page.getByTestId('chapter-title-field'));
  const rail = await rectOf(page.getByTestId('format-rail'));

  // Пара «рейл + невидимый спейсер» держит колонку ровно по центру панели.
  expect(Math.abs(field.x + field.width / 2 - (row.x + row.width / 2))).toBeLessThanOrEqual(2);

  // Рейл стоит отдельной колонкой 36px вплотную слева и не наезжает на поле.
  expect(Math.round(rail.width)).toBe(36);
  expect(rail.x + rail.width).toBeLessThanOrEqual(field.x + 0.5);
});

test('колонка текста — 840px, рамка невидима в покое и проявляется при фокусе', async ({ page }) => {
  // Широкий вьюпорт: колонка упирается в свой предел `EDITOR_COLUMN_MAX`, а не
  // в ширину панели. На 1440px три колонки оставляют редактору меньше 840px.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  // Ширина колонки — константа раскладки (`EDITOR_COLUMN_MAX`): 840px.
  const columnLocator = page.getByTestId('chapter-editor-column');
  expect(await columnLocator.evaluate(el => getComputedStyle(el).maxWidth)).toBe('840px');
  const column = await rectOf(columnLocator);
  expect(Math.abs(column.width - 840)).toBeLessThanOrEqual(1);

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
  expect(Math.abs(field.x - column.x - 40)).toBeLessThanOrEqual(1);
});

test('поля этапа начинаются с одной точки и не съезжают при смене агента', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();
  await expect(page.getByRole('tab', { name: 'Пайплайны' })).toHaveAttribute('aria-selected', 'true');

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
  await enableExpertMode(page);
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
