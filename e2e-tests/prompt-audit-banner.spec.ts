import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * Аудит промпта: если в `systemPromptOverride` книги вписан объём, не совпадающий
 * с настройками книги, диалог «Внешний чат» показывает предупреждение с бейджем
 * источника и ведёт к правке («Изменить объём» → «Объём и число глав»).
 *
 * Предупреждение не блокирует работу: кнопка «Применить» остаётся доступной как
 * только ответ разобран, но сам баннер виден сразу.
 */

const OVERRIDE = [
  '[РОЛЬ]',
  'Ты — автор мистических повестей.',
  '',
  '[ОБЪЁМ]',
  'Пиши главу объёмом 2500–5000 слов.',
].join('\n');

const AUDIT_PIPELINE: Pipeline = {
  id: 'pipeline-audit',
  name: 'Прогон с override',
  stages: [
    {
      id: 'text',
      agentId: 'writer',
      kind: 'prose',
      label: 'Текст главы',
      icon: 'pen',
      enabled: true,
      mode: 'external',
      externalChatId: 'deepseek',
      systemPromptOverride: OVERRIDE,
    },
  ],
};

const BOOK: BookFixture = {
  id: 'prompt-audit-book-1',
  title: 'Соль и пепел',
  genre: 'Мистика',
  synopsis: 'Книга для проверки аудита промпта.',
  pipeline: AUDIT_PIPELINE,
  chapters: [
    {
      id: 'prompt-audit-ch-1',
      number: 1,
      title: 'Глава 1: Ночь',
      plan: 'Смотритель выходит на берег.',
      content: 'Ночь пахла солью и пеплом.',
    },
  ],
};

test('аудит промпта предупреждает о чужом объёме и ведёт к настройке', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Вход в диалог внешнего чата — канал «Чат» и главная кнопка строки: пункт
  // меню «…» удалён, отдельной кнопки в шапке нет. Глава закрыта, поэтому этап
  // сначала выбирается чипсом, и только потом становится главной кнопкой.
  await page.getByTestId('stage-channel-external').click();
  await page.getByTestId('pipeline-stage-chip-text').click();
  await page.getByTestId('action-bar-primary').click();
  await expect(page.getByRole('heading', { name: /Внешний чат:/ })).toBeVisible();

  const banner = page.getByTestId('prompt-audit-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('override книги');
  await expect(banner).toContainText('2500–5000');
  // Подсказка про объём книги: по умолчанию 800–1600 слов.
  await expect(banner).toContainText('800–1600');

  await page.getByTestId('prompt-audit-fix-volume').click();
  await expect(page.getByRole('heading', { name: 'Объём и число глав' })).toBeVisible();
});
