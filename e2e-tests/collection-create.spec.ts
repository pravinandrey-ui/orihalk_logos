import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Сборник рассказов: тип выбирается в мастере (второй кнопки в шапке нет),
 * объём задаётся рассказами, а рабочая зона группирует главы по рассказам. Без
 * ключа провайдера структура собирается заготовками, поэтому путь проходит
 * целиком и без API.
 */

const BOOK: BookFixture = {
  id: 'collection-create-book-1',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга, рядом с которой создаётся сборник.',
  chapters: [
    {
      id: 'collection-create-ch-1',
      number: 1,
      title: 'Глава 1: Прилив',
      content: 'Море молчало всю ночь.',
    },
  ],
};

test('мастер создаёт сборник с группировкой глав по рассказам', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  // Приложение открывается в рабочей зоне последней книги — вход в «Проекты».
  await page.getByRole('button', { name: 'Книги', exact: true }).click();

  // Второй кнопки «Начать сборник» в шапке нет: сборник — тип произведения,
  // поэтому он выбирается на первом шаге того же мастера.
  await expect(page.getByTestId('projects-new-collection')).toHaveCount(0);
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await expect(page.getByRole('button', { name: /Шаг 1 из 4/ })).toBeVisible();

  // Тип произведения — один сегментный радиогруппа-контрол: три равных сегмента.
  const kindGroup = page.getByRole('radiogroup', { name: 'Тип произведения' });
  const collectionOption = kindGroup.getByRole('radio', { name: 'Сборник', exact: true });
  await collectionOption.click();
  await expect(collectionOption).toHaveAttribute('aria-checked', 'true');

  await page.getByTestId('wizard-title-input').fill('Ночные рассказы');
  await page.getByRole('button', { name: 'Далее' }).click();

  // Объём сборника задаётся рассказами и главами в рассказе, а не главами книги.
  await expect(page.getByTestId('wizard-story-count')).toHaveValue('5');
  await page.getByTestId('wizard-story-count').fill('3');
  await page.getByTestId('wizard-chapters-per-story').fill('1');
  // Итог живёт в подписи плитки «Итог», а строка сбора говорит структуру: числа
  // из подписи в ней больше нет, поэтому проверяем каждую там, где она стоит.
  await expect(page.getByTestId('wizard-tile-total')).toContainText('≈ 3 главы');
  await expect(page.getByTestId('wizard-collection-total')).toContainText(
    'Структура: 3 рассказа, в каждом 1 глава'
  );

  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 4 из 4/ })).toBeVisible();
  await page.getByRole('button', { name: 'Создать сборник' }).click();

  // Рабочая зона сборника: дерево рассказов и позиция главы внутри рассказа.
  const tree = page.getByTestId('chapter-tree-stories');
  await expect(tree).toBeVisible({ timeout: 30_000 });
  await expect(tree).toContainText('Рассказов: 3');
  await expect(page.getByTestId('chapter-indicator-position')).toContainText('Рассказ 1 из 3');

  // Пайплайны сборника: свои пресеты доступны, универсальные тоже.
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();
  await expect(page.getByTestId('pipeline-preset-collection-full')).toBeVisible();
  // Свои пресеты сборника идут первой группой: список отвечает, откуда контур.
  await expect(page.getByText('Пресеты сборника')).toBeVisible();
  await expect(page.getByText('Универсальные')).toBeVisible();
});

test('книга не предлагает пресеты сборника', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();

  // Универсальные пресеты на месте, контур сборника книге не показывается: без
  // своих пресетов группа одна — «Пресеты».
  await expect(page.getByTestId('pipeline-preset-deep')).toBeVisible();
  await expect(page.getByTestId('pipeline-preset-collection-full')).toHaveCount(0);
  await expect(page.getByText('Пресеты сборника')).toHaveCount(0);
});
