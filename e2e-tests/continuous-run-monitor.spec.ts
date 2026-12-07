import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * Прогон книги: окно, полоса и пути между ними.
 *
 * Монитор прогона — **одно** окно (`continuous-run-monitor`), которое
 * открывается само на старте и на каждой новой паузе. Полоса `h-12`
 * (`continuous-run-dock`, `data-collapsed="true"`) — его свёрнутое состояние, а
 * не второе место монитора: «Свернуть» окно закрывает, прогон продолжает идти, а
 * клик по полосе возвращает то же окно.
 *
 * Прогон без API: единственный этап пайплайна — «Текст», а глава 1 уже написана,
 * поэтому первый этап пропускается и прогон встаёт на паузе между главами.
 */

const PROSE_PIPELINE: Pipeline = {
  id: 'pipeline-monitor',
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
  id: 'run-monitor-book',
  title: 'Соляной журнал',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который перестал зажигать маяк.',
  pipeline: PROSE_PIPELINE,
  // Остаток до финала — 2 главы: размер прогона по умолчанию тоже 2.
  targetChapterCount: 3,
  chapters: [
    {
      id: 'monitor-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель гаснет свет и уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
      summary: 'Маяк включился без смотрителя.',
    },
    { id: 'monitor-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
    { id: 'monitor-ch-3', number: 3, title: 'Соляная дорога', plan: '', content: '' },
  ],
};

test('окно прогона открывается само, сворачивается в полосу и возвращается', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  // Спек про окно, а не про выбор старта: начинаем с главы 1 (она написана),
  // чтобы первый этап честно пропустился и прогон встал на паузе между главами.
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  // Старт прогона — повод открыть окно без кликов.
  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toBeVisible();
  await expect(monitor.getByRole('heading', { name: /Прогон книги/ })).toBeVisible();

  // **Одна кнопка закрытия.** Встроенный крестик `DialogContent` выключен
  // (`hideClose`), «Свернуть» стоит в шапке одна: два входа к одному действию
  // в одной точке — это два способа закрыть одно окно.
  await expect(monitor.getByTestId('run-monitor-collapse')).toHaveCount(1);
  await expect(monitor.getByTestId('run-monitor-collapse')).toHaveText('Свернуть');
  await expect(monitor.getByTestId('dialog-close')).toHaveCount(0);

  // Таймлайн: две главы прогона, у каждой — свой чипс этапа.
  const rows = monitor.getByTestId('run-timeline-chapter');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Ночная смена');

  // Глава 1 уже написана: «Текст» пропущен, глава при этом пройдена.
  await expect(rows.first()).toHaveAttribute('data-status', 'done');
  await expect(rows.first().getByTestId('run-stage-text')).toHaveAttribute('data-status', 'skipped');

  // Прогон дошёл до паузы между главами — окно говорит, чего он ждёт.
  await expect(monitor).toContainText('Глава 1 готова');

  // «Свернуть» — не «Стоп»: прогон жив, пауза остаётся в полосе.
  await monitor.getByTestId('run-monitor-collapse').click();
  await expect(monitor).toHaveCount(0);

  const dock = page.getByTestId('continuous-run-dock');
  await expect(dock).toBeVisible();
  await expect(dock).toHaveAttribute('data-collapsed', 'true');
  await expect(dock.getByTestId('run-dock-strip')).toContainText('Глава 1 готова');

  // Сама полоса — второй вход в то же окно.
  await dock.getByTestId('run-dock-strip').click();
  await expect(monitor).toBeVisible();
  await expect(monitor.getByTestId('run-timeline-chapter')).toHaveCount(2);

  // «Стоп» живёт в подвале окна: остановка не закрывает его — остаётся журнал.
  await monitor.getByRole('button', { name: 'Стоп' }).click();
  await expect(monitor).toBeVisible();
  await expect(monitor.getByTestId('run-monitor-close')).toBeVisible();

  await monitor.getByTestId('run-monitor-collapse').click();
  await expect(dock.getByTestId('run-dock-strip')).toContainText('Прогон остановлен');
});

test('вкладка «Текст главы» в окне читает главу прогона, не уводя из редактора', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toBeVisible();

  // Прогон стоит на паузе после главы 1 — вкладка открывает именно её текст.
  await monitor.getByTestId('run-tab-text').click();
  await expect(monitor.getByTestId('run-text-pane')).toContainText('Маяк включился сам');

  // Окно можно свернуть, и поле письма остаётся там же, где было.
  await monitor.getByTestId('run-monitor-collapse').click();
  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();
  await expect(editor).toContainText('Маяк включился сам');

  // Проза выровнена по ширине (правило DESIGN_SYSTEM: только текст главы).
  const align = await editor.evaluate(node => window.getComputedStyle(node).textAlign);
  expect(align).toBe('justify');
});
