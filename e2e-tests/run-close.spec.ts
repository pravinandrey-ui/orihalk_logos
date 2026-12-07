import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * «Закрыть прогон»: после завершения сессию нужно чем-то закрыть.
 *
 * Прогон живёт в двух состояниях одного окна: открытое окно
 * (`continuous-run-monitor`) и полоса `h-12` (`continuous-run-dock`) после
 * «Свернуть». Закрытие сессии убирает и полосу, и окно, но чистит только
 * эфемерный стор прогона — текст книги, журнал вызовов и статистика токенов
 * остаются на месте.
 */
const PROSE_PIPELINE: Pipeline = {
  id: 'pipeline-close-run',
  name: 'Только текст',
  stages: [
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
  id: 'close-run-book',
  title: 'Соляной журнал',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который перестал зажигать маяк.',
  pipeline: PROSE_PIPELINE,
  targetChapterCount: 3,
  chapters: [
    {
      id: 'close-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель гаснет свет и уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
      summary: 'Маяк включился без смотрителя.',
    },
    { id: 'close-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
    { id: 'close-ch-3', number: 3, title: 'Соляная дорога', plan: '', content: '' },
  ],
};

test('закрытие прогона убирает окно и полосу, а текст главы оставляет', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  // Глава 1 написана: начинаем с неё, чтобы прогон сразу встал на паузе и не
  // тратил вызовы модели.
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toContainText('Глава 1 готова');

  await monitor.getByRole('button', { name: 'Стоп' }).click();
  await expect(monitor.getByTestId('run-monitor-close')).toBeVisible();

  // «Закрыть прогон» — в подвале окна: сессия уходит вместе с окном.
  await monitor.getByTestId('run-monitor-close').click();
  await expect(monitor).toHaveCount(0);
  await expect(page.getByTestId('continuous-run-dock')).toHaveCount(0);
  // Строка «Прогон остановлен» ушла вместе с прогоном.
  await expect(page.getByText(/Прогон остановлен/)).toHaveCount(0);

  // Прогон — сессия: текст книги и рабочая зона на месте.
  await expect(page.getByTestId('chapter-rich-editor')).toContainText('Маяк включился сам');
  await expect(page.getByTestId('action-bar')).toBeVisible();
});

test('после остановки прогон закрывается и с полосы', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  const dock = page.getByTestId('continuous-run-dock');
  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toBeVisible();

  // Свернули окно и остановили прогон из того же окна — полоса осталась.
  await monitor.getByTestId('run-monitor-collapse').click();
  await expect(dock.getByTestId('run-dock-strip')).toContainText('Глава 1 готова');
  await dock.getByTestId('run-dock-strip').click();
  await monitor.getByRole('button', { name: 'Стоп' }).click();
  await monitor.getByTestId('run-monitor-collapse').click();

  const closeButton = page.getByTestId('run-dock-close');
  await expect(closeButton).toBeVisible();
  await expect(closeButton).toHaveAttribute('aria-label', 'Закрыть прогон');
  await closeButton.click();

  await expect(page.getByTestId('continuous-run-dock')).toHaveCount(0);
  await expect(page.getByTestId('continuous-run-monitor')).toHaveCount(0);
  await expect(page.getByTestId('chapter-rich-editor')).toContainText('Маяк включился сам');
});
