import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * «Стоп» и «Вызовы» прогона.
 *
 * Полоса прогона — единственное место, видимое всегда: если из неё нельзя
 * остановить прогон, автор остаётся с живым `isRunning`, неработающим
 * «Закрыть» и вечным ожиданием. Поэтому тест проверяет именно пару «Стоп в
 * полосе → прогон закончен → сессию можно закрыть».
 *
 * Прогон без API: в пайплайне только «Текст», глава 1 уже написана, поэтому
 * первый этап пропускается и прогон встаёт на паузе между главами — запросов
 * модели тест не делает.
 */

const PROSE_PIPELINE: Pipeline = {
  id: 'pipeline-stop',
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
  id: 'run-stop-book',
  title: 'Соляной журнал',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который перестал зажигать маяк.',
  pipeline: PROSE_PIPELINE,
  targetChapterCount: 3,
  chapters: [
    {
      id: 'stop-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель гаснет свет и уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
      summary: 'Маяк включился без смотрителя.',
    },
    { id: 'stop-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
    { id: 'stop-ch-3', number: 3, title: 'Соляная дорога', plan: '', content: '' },
  ],
};

async function startPausedRun(page: Parameters<typeof gotoApp>[0]): Promise<void> {
  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  // Глава 1 написана: начинаем с неё, чтобы прогон встал на паузе между главами.
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();
}

test('«Стоп» в полосе прогона завершает прогон, и сессия закрывается', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await startPausedRun(page);

  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toContainText('Глава 1 готова');

  // Полоса — свёрнутое окно: остановка должна быть доступна именно из неё.
  await monitor.getByTestId('run-monitor-collapse').click();
  const dock = page.getByTestId('continuous-run-dock');
  await expect(dock.getByTestId('run-dock-strip')).toContainText('Глава 1 готова');

  const stop = dock.getByTestId('run-dock-stop');
  await expect(stop).toHaveAttribute('aria-label', 'Остановить прогон');
  await stop.click();

  // Прогон закончился: подпись говорит «остановлен», кнопка «Стоп» исчезла,
  // а «Закрыть» доступна — ждать `finally` автору не нужно.
  await expect(dock.getByTestId('run-dock-strip')).toContainText(/остановлен/i);
  await expect(dock.getByTestId('run-dock-stop')).toHaveCount(0);

  // «Продолжить» на телефоне может остаться одной иконкой: имя есть всегда.
  await expect(dock.getByTestId('run-dock-resume')).toHaveAttribute(
    'aria-label',
    'Продолжить прогон'
  );

  const close = dock.getByTestId('run-dock-close');
  await expect(close).toBeVisible();
  await close.click();
  await expect(page.getByTestId('continuous-run-dock')).toHaveCount(0);

  // Прогон — сессия: текст главы и рабочая зона остаются на месте.
  await expect(page.getByTestId('chapter-rich-editor')).toContainText('Маяк включился сам');
});

test('вкладка «Вызовы» показывает лог запросов прогона', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await startPausedRun(page);

  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toBeVisible();

  // Без ключа провайдера прогон до модели не доходит: вкладка честно говорит,
  // что вызовов не было, вместо пустого экрана.
  await monitor.getByTestId('run-tab-calls').click();
  await expect(monitor.getByText('Вызовов в этом прогоне ещё не было.')).toBeVisible();
  await expect(monitor.getByText(/Активного запроса нет/)).toBeVisible();

  // Список закрытых вызовов — отдельный вход, а не второй журнал.
  await monitor.getByTestId('run-tab-journal').click();
  await expect(monitor.getByTestId('run-event-log')).toBeVisible();
});
