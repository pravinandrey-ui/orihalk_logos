import { test, expect } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * «Детали → Агенты»: плитки сеткой вместо плоских строк.
 *
 * Было: узкая колонка `lg:col-span-3` (≈288px) и строка `p-3` — имя, роль и
 * метки, без описания. Плитка среднего размера (`min-h-[7rem]`) добавляет
 * описание двумя строками, а метки уносит вниз; сетка даёт описанию место, а
 * редактор уезжает под неё. Колонок три от `xl` (в контейнере `max-w-6xl` две
 * растягивали плитку до 548px), две от `sm`. Проверяем геометрию, а не классы:
 * соседние плитки стоят в одной строке, имя не обрезано, метки — ниже имени,
 * описание видно.
 */

const LONG_NAMED_SERVICE_AGENTS = [
  'importMetaAnalyst', // Метаданные импортированной книги
  'styleSecretary', // Секретарь стиля
  'bookArchitect', // Архитектор книги
];

async function openAgents(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Агенты' }).click();
}

/** Имя плитки не обрезано по горизонтали (перенос до двух строк разрешён). */
async function expectNameNotClipped(page: Page, id: string): Promise<void> {
  const clipped = await page
    .getByTestId(`agent-row-name-${id}`)
    .evaluate(element => element.scrollWidth > element.clientWidth + 1);
  expect(clipped, `имя ${id} не должно обрезаться`).toBe(false);
}

test('плитки команды стоят сеткой, с описанием и метками под именем', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  await openAgents(page);

  const outliner = page.getByTestId('agent-row-outliner');
  const writer = page.getByTestId('agent-row-writer');
  await expect(outliner).toBeVisible();
  await expect(writer).toBeVisible();

  const first = await outliner.boundingBox();
  const second = await writer.boundingBox();
  expect(first, 'плитка «Архитектора сюжета» должна быть видна').not.toBeNull();
  expect(second, 'плитка «Автора» должна быть видна').not.toBeNull();

  // Соседи делят строку, но не место по горизонтали.
  expect(Math.abs(first!.y - second!.y)).toBeLessThanOrEqual(1);
  expect(second!.x).toBeGreaterThan(first!.x + first!.width - 1);
  // И ширины хватает на описание: плитка заметно шире прежней строки списка.
  expect(Math.round(first!.width)).toBeGreaterThan(200);

  // Описание — то, чего раньше не было вовсе.
  const description = page.getByTestId('agent-tile-description-outliner');
  await expect(description).toBeVisible();
  expect((await description.textContent())?.trim().length ?? 0).toBeGreaterThan(0);

  const name = page.getByTestId('agent-row-name-outliner');
  const meta = page.getByTestId('agent-row-meta-outliner');
  await expectNameNotClipped(page, 'outliner');
  await expect(meta).toContainText('TEXT');

  // Роль не печатается второй подписью об одном: она ушла в подсказку плитки и
  // осталась в редакторе — в плитке `truncate` резал её до «Глубокий анализ и …».
  await expect(page.getByTestId('agent-row-role-outliner')).toHaveCount(0);
  await expect(outliner).toHaveAttribute('title', /.+/);

  // Метки идут ниже имени: имя занимает свою строку и не ужимается бейджами.
  const nameBox = await name.boundingBox();
  const metaBox = await meta.boundingBox();
  expect(nameBox).not.toBeNull();
  expect(metaBox).not.toBeNull();
  expect(metaBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height - 0.5);
});

/**
 * Три колонки от `xl`: на широком экране в ряд встают три плитки, четвёртая
 * начинает второй ряд. Две колонки в контейнере `max-w-6xl` растягивали плитку
 * до 548px — вдвое шире нужного, а команда занимала четыре ряда вместо трёх.
 */
test('на широком экране команда идёт в три колонки', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await enableExpertMode(page);
  await gotoApp(page);
  await openAgents(page);

  await expect(page.getByTestId('agent-row-outliner')).toBeVisible();

  const boxes = await page.$$eval('button[data-testid^="agent-row-"]', elements =>
    elements.map(element => {
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width };
    })
  );
  expect(boxes.length, 'в команде больше трёх агентов').toBeGreaterThan(3);

  // Первые три плитки — одна строка; четвёртая уже ниже.
  expect(Math.abs(boxes[0].y - boxes[2].y)).toBeLessThanOrEqual(1);
  expect(boxes[3].y).toBeGreaterThan(boxes[0].y + 1);
  // Плитка стала уже прежних 548px, но описанию места хватает.
  expect(Math.round(boxes[0].width)).toBeGreaterThan(300);
  expect(Math.round(boxes[0].width)).toBeLessThan(450);
});

test('«Служебные» — та же сетка, но без бейджа «служебный»', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  await openAgents(page);

  // Служебные свёрнуты по умолчанию — раскрываем их штатной шапкой.
  await page.getByRole('button', { name: /^Служебные/ }).click();

  for (const id of LONG_NAMED_SERVICE_AGENTS) {
    const name = page.getByTestId(`agent-row-name-${id}`);
    await expect(name).toBeVisible();
    await expectNameNotClipped(page, id);

    // Группа уже сказала «служебные»: метка внутри плитки не повторяет это,
    // а формат ответа остаётся — от него зависит, ждать ли JSON-схему.
    const meta = page.getByTestId(`agent-row-meta-${id}`);
    await expect(meta).toContainText('JSON');
    await expect(meta).not.toContainText('служебный');

    await expect(page.getByTestId(`agent-tile-description-${id}`)).toBeVisible();
  }
});

/**
 * Форма своего агента живёт над сеткой, а не в узкой колонке: у неё есть ширина
 * для температуры, формата ответа и режима входа. Созданный агент сразу
 * появляется плиткой и открывается в редакторе.
 */
test('свой агент создаётся формой над сеткой и открывается в редакторе', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  await openAgents(page);

  await page.getByTestId('agents-create').click();
  const form = page.getByTestId('agent-create-form');
  await expect(form).toBeVisible();

  await form.getByPlaceholder('Название').fill('Следователь');
  await form
    .getByPlaceholder(/Системный промпт/)
    .fill('Ты следователь. Ищи улики и не выдумывай фактов.');
  await form.getByRole('button', { name: 'Создать' }).click();

  // Форма закрылась, а выбор перешёл на нового агента: имя в редакторе —
  // единственный ответ на «что произошло».
  await expect(page.getByTestId('agent-create-form')).toHaveCount(0);
  await expect(page.getByTestId('agent-editor-name')).toHaveText('Следователь');
  await expect(page.getByTestId('agent-system-prompt')).toHaveValue(
    'Ты следователь. Ищи улики и не выдумывай фактов.'
  );
});

test('выбор плитки показывает агента в редакторе под сеткой', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableExpertMode(page);
  await gotoApp(page);
  await openAgents(page);

  await page.getByRole('button', { name: /^Служебные/ }).click();
  await page.getByTestId('agent-row-importMetaAnalyst').click();

  // Редактор живёт под сеткой: выбор плитки обязан подвести его в видимую
  // область, иначе нажатие не даёт видимого следствия.
  const editor = page.getByTestId('agent-editor');
  await editor.scrollIntoViewIfNeeded();
  await expect(editor).toBeInViewport();

  const name = page.getByTestId('agent-editor-name');
  await expect(name).toHaveText('Метаданные импортированной книги');
  await expect(page.getByTestId('agent-editor-meta')).toContainText('служебный');

  // Заголовок редактора не обрезан по горизонтали (перенос по словам разрешён).
  const clipped = await name.evaluate(element => element.scrollWidth > element.clientWidth + 1);
  expect(clipped).toBe(false);
});
