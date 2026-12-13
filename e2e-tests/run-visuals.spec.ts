import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import type { Pipeline } from '../src/types/pipeline';

/**
 * Визуализация прогона и режим фокусировки.
 *
 * Всё содержимое монитора живёт в одном окне (`continuous-run-monitor`), а
 * полоса `h-12` — его свёрнутое состояние. Этого достаточно, чтобы проверить:
 *  - заголовок вкладки отвечает на «идёт ли прогон» и ставит паузу выше прогресса;
 *  - кольцо «главы / этапы» стоит в полосе и в окне;
 *  - сегмент «Список / Карта» переключает таймлайн на карту глав × этапов;
 *  - журнал событий помнит старт и этап, а не только текущее состояние;
 *  - в режиме фокусировки окно закрывается само, а прогон виден капсулой HUD,
 *    клик по которой возвращает то же окно.
 */

const PROSE_PIPELINE: Pipeline = {
  id: 'pipeline-visuals',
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
  id: 'run-visuals-book',
  title: 'Соляной журнал',
  genre: 'Мистика',
  synopsis: 'Повесть о смотрителе, который перестал зажигать маяк.',
  pipeline: PROSE_PIPELINE,
  targetChapterCount: 3,
  chapters: [
    {
      id: 'visuals-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель гаснет свет и уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
      summary: 'Маяк включился без смотрителя.',
    },
    { id: 'visuals-ch-2', number: 2, title: 'Пустой причал', plan: '', content: '' },
    { id: 'visuals-ch-3', number: 3, title: 'Соляная дорога', plan: '', content: '' },
  ],
};

test('прогон показывает кольцо, карту и журнал, а пауза попадает в заголовок вкладки', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  // Спек про визуализацию, а не про выбор старта: глава 1 написана, поэтому
  // начинаем с неё — первый этап пропускается и прогон встаёт на паузе.
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toBeVisible();

  // Прогресс в окне: полоса глав и метрика «до финала» (кольцо — в полосе).
  await expect(monitor).toContainText('До финала осталось 2 главы');

  // Прогон встал на паузу между главами — пауза важнее прогресса.
  await expect(monitor).toContainText('Глава 1 готова');
  await expect(page).toHaveTitle(/Ожидает решения/);

  // Журнал: старт и этап остаются следом, а не исчезают вместе с тостом.
  await monitor.getByTestId('run-tab-journal').click();
  await expect(monitor.getByTestId('run-event-log')).toContainText('Прогон запущен');
  await monitor.getByTestId('run-tab-run').click();

  // «Карта» — сетка глав × этапов; «Список» возвращает таймлайн.
  await monitor.getByTestId('run-view-map').click();
  await expect(monitor.getByTestId('run-heatmap')).toBeVisible();
  await expect(monitor.getByTestId('run-timeline-chapter')).toHaveCount(0);

  await monitor.getByTestId('run-view-list').click();
  await expect(monitor.getByTestId('run-timeline-chapter')).toHaveCount(2);

  // Кольцо «главы / этапы» живёт в свёрнутой полосе: это то же состояние.
  await monitor.getByTestId('run-monitor-collapse').click();
  const dock = page.getByTestId('continuous-run-dock');
  const ring = dock.getByTestId('run-progress-ring').first();
  await expect(ring).toBeVisible();
  await expect(ring).toHaveAttribute('aria-label', /Главы \d+ из \d+/);
  await expect(dock.getByTestId('run-dock-strip')).toContainText('Глава 1 готова');

  // Остановка: заголовок перестаёт врать про паузу.
  await dock.getByTestId('run-dock-strip').click();
  await monitor.getByRole('button', { name: 'Стоп' }).click();
  await expect(page).toHaveTitle(/Прогон остановлен/);
});

test('в режиме фокусировки окно закрывается, прогон виден капсулой HUD', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Непрерывная генерация' }).click();
  await page.getByLabel('Начать с главы').fill('1');
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();

  const monitor = page.getByTestId('continuous-run-monitor');
  await expect(monitor).toContainText('Глава 1 готова');

  // Окно — слой 50: пока оно открыто, шапка `aria-hidden` и недоступна.
  // Сворачиваем, как это сделал бы автор, и только потом уходим в фокус.
  await monitor.getByTestId('run-monitor-collapse').click();
  await expect(monitor).toHaveCount(0);

  await page.getByRole('button', { name: 'Режим фокусировки' }).click();

  // В zen-режиме нет ни полосы, ни окна: окно закрывает сам вход в фокус.
  await expect(page.getByTestId('continuous-run-dock')).toHaveCount(0);
  await expect(monitor).toHaveCount(0);

  const hud = page.getByTestId('zen-run-hud');
  await expect(hud).toBeVisible();
  await expect(hud.getByTestId('zen-run-hud-ring')).toBeVisible();
  await expect(hud).toContainText('Глава 1 готова');
  // Слой выше диалогов: иначе клик по капсуле закрывал бы открытое окно.
  await expect(hud).toHaveAttribute('data-dialog-guard', /.*/);
  // На телефоне подпись действия скрыта: имя обязано остаться в aria-label.
  await expect(hud.getByTestId('zen-run-hud-pause-action')).toHaveAttribute(
    'aria-label',
    'Дальше'
  );

  // Капсула открывает то же окно — прочитать журнал можно и из фокуса.
  await hud.getByRole('button', { name: /Глава 1 готова/ }).click();
  await expect(monitor).toBeVisible();
  await expect(monitor.getByTestId('run-timeline-chapter')).toHaveCount(2);

  // Esc при открытом мониторе закрывает только его: из фокуса не выходим.
  await page.keyboard.press('Escape');
  await expect(monitor).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Выйти из фокуса' })).toBeVisible();

  // «Выйти из фокуса» возвращает полосу — прогон никуда не делся.
  await page.getByRole('button', { name: 'Выйти из фокуса' }).click();
  await expect(page.getByTestId('continuous-run-dock')).toBeVisible();
});
