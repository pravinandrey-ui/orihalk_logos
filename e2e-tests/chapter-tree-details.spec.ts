import { expect, test } from './fixtures/app';
import { type Locator } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * «Структура книги» → детали главы.
 *
 * Раскрытая строка главы отвечает на вопрос «что с текстом»: объём, изменения
 * мира, когда правился и сколько у него версий. Плана здесь больше нет — он
 * живёт в правой панели, где его читают и правят (один факт — одно место).
 *
 * Второй тест — про ритм списка: отступ над главой 1 равен отступу между
 * главами, дерево читается как список, а не «книга + прилипшая глава».
 */

const NOW = Date.now();

const BOOK: BookFixture = {
  id: 'tree-details-book',
  title: 'Дерево деталей',
  genre: 'Проза',
  synopsis: 'Книга для проверки деталей главы в дереве.',
  chapters: [
    {
      id: 'tree-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'ПЛАН-МАРКЕР: этого текста в дереве быть не должно.',
      content: 'Тихий вечер.\n\nМаяк включился сам.',
      contentUpdatedAt: NOW,
      entitiesChanged: [
        {
          id: 'change-1',
          entityType: 'locations',
          entityId: 'loc-1',
          entityName: 'Маяк',
          action: 'updated',
          details: 'Смотритель погасил свет',
          timestamp: NOW,
        },
        {
          id: 'change-2',
          entityType: 'characters',
          entityId: 'char-1',
          entityName: 'Морган',
          action: 'created',
          details: 'Появился в главе',
          timestamp: NOW,
        },
      ],
      contentHistory: [
        { content: 'Черновик первый.', description: 'Срез 1' },
        { content: 'Черновик второй.', description: 'Срез 2' },
      ],
    },
    { id: 'tree-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
  ],
};

/** Прямоугольник элемента: ошибка вместо `null`, чтобы тест падал понятно. */
async function rectOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  expect(box, 'элемент должен быть видим и иметь размеры').not.toBeNull();
  return box!;
}

test('раскрытая глава показывает сцены и быстрый вход к версиям — без плана и служебной сводки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tree = page.getByTestId('chapter-tree');
  await tree.getByRole('button', { name: 'Детали главы' }).first().click();

  // Вместо технической сводки — сцены и переход к истории версий.
  await expect(tree.getByTestId('chapter-tree-details-tree-ch-1')).toBeVisible();
  await expect(tree.getByTestId('chapter-tree-scene-tree-ch-1-0')).toContainText('Тихий вечер');
  await expect(tree.getByTestId('chapter-tree-add-scene-tree-ch-1')).toContainText('Сцена');
  await expect(tree.getByTestId('chapter-tree-history-tree-ch-1')).toContainText('2 версии');
  await expect(tree.getByText('2 изменения мира')).toHaveCount(0);
  await expect(tree.getByText('ПЛАН-МАРКЕР', { exact: false })).toHaveCount(0);

  // Кнопка «Сцена» добавляет новую сцену в текст главы.
  await tree.getByTestId('chapter-tree-add-scene-tree-ch-1').click();
  await expect(tree.getByTestId('chapter-tree-scene-tree-ch-1-1')).toBeVisible();

  // Быстрый переход открывает историю версий главы.
  await tree.getByTestId('chapter-tree-history-tree-ch-1').click();
  await expect(page.getByRole('dialog', { name: /Сравнение версий главы/ })).toBeVisible();
});

test('пустая глава показывает одну пустую сцену и ноль версий', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tree = page.getByTestId('chapter-tree');
  // Вторая глава пустая: одна пустая сцена, ноль версий.
  await tree.getByRole('button', { name: 'Детали главы' }).nth(1).click();

  await expect(tree.getByTestId('chapter-tree-scene-tree-ch-2-0')).toContainText('пусто');
  await expect(tree.getByTestId('chapter-tree-history-tree-ch-2')).toContainText('0 версий');
  await expect(tree.getByText('Дата правки неизвестна')).toHaveCount(0);
});

test('строку главы можно выбрать с клавиатуры, а скрытые действия видны по фокусу', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tree = page.getByTestId('chapter-tree');
  const secondRow = tree.locator('div[draggable="true"]').nth(1);

  // Строка — самостоятельная кнопка в порядке табуляции.
  await expect(secondRow).toHaveAttribute('role', 'button');
  await expect(secondRow).toHaveAttribute('tabindex', '0');

  await secondRow.focus();
  // Корзина живёт в hover-слое, но фокус внутри строки обязан её показать:
  // Tab не должен уходить на невидимую кнопку.
  await expect(secondRow.getByRole('button', { name: 'Удалить главу' })).toHaveCSS(
    'opacity',
    '1'
  );

  await page.keyboard.press('Enter');
  await expect(secondRow).toHaveAttribute('aria-current', 'true');
  await expect(page.getByTestId('chapter-title-field')).toHaveValue('Пустой причал');
});

test('отступ над главой 1 равен отступу между главами', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const tree = page.getByTestId('chapter-tree');
  // Корень — строка целиком (раскрытие и бейдж цели по главам живут в ней рядом
  // двумя действиями), а не только внутренняя кнопка раскрытия.
  const root = tree.getByTestId('chapter-tree-root');
  const rows = tree.locator('div[draggable="true"]');

  const rootBox = await rectOf(root);
  const first = await rectOf(rows.nth(0));
  const second = await rectOf(rows.nth(1));

  const gapAboveFirst = first.y - (rootBox.y + rootBox.height);
  const gapBetween = second.y - (first.y + first.height);

  expect(Math.abs(gapAboveFirst - gapBetween)).toBeLessThanOrEqual(1);
  expect(gapBetween).toBeLessThanOrEqual(6);
});
