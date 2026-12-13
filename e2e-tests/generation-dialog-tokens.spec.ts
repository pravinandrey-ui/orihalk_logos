import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * Мастер запуска решает про токены, а не про деньги.
 *
 * Три обещания экрана, которые легко сломать: оценка объёма считается заранее и
 * называет этапы, паспорт и число вызовов (без повторов/фолбэка); жёсткий лимит
 * прогона включается тут же; при внешнем канале лимит и оценка честно молчат —
 * платить нечем.
 *
 * Отдельно проверяется подтверждение пересборки плана: старт с написанной главы
 * заменяет её план (текст остаётся), поэтому прогон спрашивает об этом до
 * первого запроса, а не после.
 */

const PLAN_THEN_TEXT: Pipeline = {
  id: 'pipeline-tokens',
  name: 'План и текст',
  stages: [
    {
      id: 'plan',
      agentId: 'outliner',
      kind: 'plan',
      label: 'План',
      icon: 'plan',
      enabled: true,
      mode: 'api',
    },
    {
      id: 'text',
      agentId: 'writer',
      kind: 'prose',
      label: 'Текст',
      icon: 'pen',
      enabled: true,
      mode: 'api',
    },
  ],
};

const BOOK: BookFixture = {
  id: 'generation-tokens-book',
  title: 'Соляной журнал',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который перестал зажигать маяк.',
  pipeline: PLAN_THEN_TEXT,
  targetChapterCount: 3,
  chapters: [
    {
      id: 'tokens-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель гаснет свет и уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
    },
    { id: 'tokens-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
  ],
};

test('мастер называет объём прогона в токенах и даёт остановиться по лимиту', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  const dialog = page.getByRole('dialog', { name: 'Непрерывная генерация книги' });

  // Оценка — одна строка: вход, ответ и канал. Валюта не упоминается вовсе.
  const summary = dialog.getByTestId('generation-summary');
  await expect(summary).toContainText('входных');
  await expect(summary).toContainText('ответных');
  await expect(summary).toContainText('канал:');
  await expect(summary).toContainText('этапов и паспорта');
  await expect(summary).toContainText('повторы');

  // Лимит молчит, пока его не задали: «без лимита» — честное состояние.
  const limit = dialog.getByLabel('Остановиться после, тыс. токенов');
  await expect(limit).toHaveValue('');
  await limit.fill('500');
  await expect(
    dialog.getByText('Лимит 500 000 токенов', { exact: false })
  ).toBeVisible();

  // Внешний чат платит не нами: поле лимита исчезает, а оценка объясняет почему.
  await dialog.getByRole('button', { name: /Внешний чат/ }).click();
  await expect(dialog.getByLabel('Остановиться после, тыс. токенов')).toHaveCount(0);
  await expect(summary).toContainText('этапы идут в чат: токены API не тратятся');
});

test('старт с написанной главы подтверждает пересборку её плана', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  const dialog = page.getByRole('dialog', { name: 'Непрерывная генерация книги' });

  // Ниже фронтира текст не заменяется, а план — да; экран говорит об этом сразу.
  await dialog.getByLabel('Начать с главы').fill('1');
  await expect(dialog.getByTestId('generation-start-hint')).toContainText('пересоберёт их план');
  await expect(dialog.getByTestId('generation-summary')).toContainText('пересоберётся план');

  await dialog.getByRole('button', { name: 'Запустить', exact: true }).click();

  const replan = page.getByRole('dialog', { name: /Пересобрать план/ });
  await expect(replan).toBeVisible();
  await expect(replan.getByTestId('chapter-replan-list')).toContainText('Ночная смена');
  await expect(replan).toContainText('Готовый текст останется');

  // Отказ возвращает в мастер: ничего не запущено, прогона нет.
  await replan.getByRole('button', { name: 'Отмена' }).click();
  await expect(replan).toHaveCount(0);
  await expect(dialog).toBeVisible();
});
