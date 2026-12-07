import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import {
  gotoApp,
  registerStorageCleanup,
  seedBook,
  type BookFixture,
} from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Пикер модели этапа (Детали → Пайплайны → этап → «Модель»).
 *
 * Модель выбирают между «сильной» и «дешёвой», поэтому рядом со списком стоит
 * панель: описание, контекст, возможности (`getModelCapabilities`) и
 * ориентировочная цена курируемого каталога с оговоркой. Выбор применяется сразу —
 * «Готово» только закрывает модалку, и на это опирается весь пайплайн.
 *
 * Ключа API в тестах нет, поэтому список моделей — курируемый каталог провайдера
 * по умолчанию (DeepSeek): две модели, обе с тарифом и без контекста от API.
 */

const BOOK: BookFixture = {
  id: 'model-picker-book',
  title: 'Тихий контур',
  genre: 'Проза',
  synopsis: 'Книга для проверки пикера модели этапа.',
  chapters: [
    {
      id: 'model-picker-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Первый абзац главы.',
    },
  ],
};

/** Открывает редактор пайплайна: копия встроенного пресета правится, встроенный — нет. */
async function openPipelineCopy(page: Page): Promise<void> {
  registerStorageCleanup({
    localKeys: [STORAGE_KEYS.pipelines],
    dbKeys: [STORAGE_KEYS.pipelines],
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await enableExpertMode(page);
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Пайплайны' }).click();
  await expect(page.getByTestId('pipelines-builtin-badge')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('pipelines-copy-builtin').click();
  await expect(page.getByTestId('pipelines-builtin-badge')).toHaveCount(0);
}

test('панель модели показывает контекст, возможности и ориентировочную цену', async ({ page }) => {
  await openPipelineCopy(page);

  const trigger = page.getByTestId('stage-model-trigger').first();
  await expect(trigger).toBeEnabled();
  await trigger.click();

  // Курсор после клика остаётся над будущим списком: строка под ним сразу
  // считается наведённой. Уводим мышь в угол, чтобы проверить именно состояние
  // «ничего не выбрано».
  await page.mouse.move(0, 0);

  // Панель стоит рядом со списком с самого открытия и не пустует: до наведения
  // в ней подсказка, а не белое поле.
  const detail = page.getByTestId('stage-model-detail');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('Наведите модель');

  await page.getByTestId('stage-model-option-deepseek-chat').hover();
  // Фокус строки действительно переставил панель на эту модель.
  await expect(detail).toContainText('DeepSeek-V3');
  await expect(detail).toContainText('JSON-режим');
  await expect(detail).toContainText('есть');
  // Провайдер контекст не отдал — панель говорит это прямо.
  await expect(detail).toContainText('провайдер не отдал');
  // Цена курируемой модели известна, и оговорка на месте.
  await expect(detail).toContainText('за 1 млн токенов');
  await expect(detail).toContainText('тариф провайдера может отличаться');
});

test('reasoner-модель честно помечена: нет JSON-режима и температуры', async ({ page }) => {
  await openPipelineCopy(page);

  await page.getByTestId('stage-model-trigger').first().click();
  await page.getByTestId('stage-model-option-deepseek-reasoner').hover();

  const detail = page.getByTestId('stage-model-detail');
  await expect(detail).toContainText('DeepSeek-R1');
  await expect(detail).toContainText('нет — только текст');
  await expect(detail).toContainText('игнорируется');
});

test('выбор применяется сразу, «Готово» только закрывает', async ({ page }) => {
  await openPipelineCopy(page);

  const trigger = page.getByTestId('stage-model-trigger').first();
  await trigger.click();
  await page.getByTestId('stage-model-option-deepseek-chat').click();

  // Модалка закрылась самим выбором — модель уже записана в этап.
  await expect(page.getByTestId('stage-model-detail')).toHaveCount(0);
  await expect(trigger).toContainText('deepseek-chat');
});

