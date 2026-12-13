import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Диагностика локального сервера в настройках API.
 *
 * Сбой запроса к `localhost` браузер не объясняет: «сервер не запущен» и «нет
 * заголовков CORS» выглядят одинаково. Поэтому после неудачной проверки
 * соединения блок «Проверить окружение» раскрывается сам и называет причину, а к
 * ней прикладывает готовую команду — её и проверяем.
 *
 * Настоящий Ollama в прогоне не поднимаем: запросы к нему обрываются, что для
 * браузера неотличимо от выключенного сервера.
 */

const BOOK: BookFixture = {
  id: 'local-diagnostics-book',
  title: 'Тихий порт',
  genre: 'Проза',
  synopsis: 'Книга для проверки диагностики локальной модели.',
  chapters: [{ id: 'local-diagnostics-ch-1', number: 1, title: 'Пролог', content: 'Море молчало.' }],
};

test('сбой проверки соединения раскрывает причину и команду запуска', async ({ page }) => {
  // Сервер «выключен»: любой запрос к нему обрывается на уровне сети.
  await page.route('http://localhost:11434/**', route => route.abort('failed'));

  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  // Вход в диалог API живёт в разделе «Подключение»: страница показывает один
  // раздел за раз, поэтому без этого клика кнопки на экране просто нет.
  await page.getByTestId('settings-nav-service').click();
  await page.getByTestId('settings-open-api').click();
  await page.getByTestId('provider-tab-local').click();

  // Проверка соединения падает — вместо «повторите» появляется причина.
  const diagnostics = page.getByTestId('provider-local-diagnostics');
  await expect(diagnostics).toBeVisible({ timeout: 20_000 });

  const reachable = page.getByTestId('local-diagnostic-reachable');
  await expect(reachable).toHaveAttribute('data-status', 'error');
  await expect(reachable).toContainText('не отвечает');

  // Подсказка — данные, а не текст в вёрстке: команда запуска на месте и копируется.
  const fix = page.getByTestId('local-diagnostic-fix');
  await expect(fix).toBeVisible();
  await expect(fix).toContainText('ollama serve');
  await expect(page.getByTestId('local-diagnostic-copy-0')).toBeVisible();

  // Модель не проверяется, пока сервер молчит: шаг честно пропущен.
  await expect(page.getByTestId('local-diagnostic-chat')).toHaveAttribute('data-status', 'skip');
});

test('адрес без схемы ловится до сети и подсказывает форму записи', async ({ page }) => {
  // Первая проверка при открытии вкладки тоже не должна ждать настоящий сервер.
  await page.route('http://localhost:11434/**', route => route.abort('failed'));

  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByTestId('settings-nav-service').click();
  await page.getByTestId('settings-open-api').click();
  await page.getByTestId('provider-tab-local').click();

  // Ждём отчёт первой проверки: пока он идёт, кнопка «Проверить снова» заблокирована.
  await expect(page.getByTestId('local-diagnostic-url')).toBeVisible({ timeout: 20_000 });

  // `localhost:11434` браузер разбирает как URL со схемой `localhost:` — ошибка
  // видна без единого запроса, поэтому дальше тест от сети не зависит.
  await page.getByTestId('provider-local-base').fill('localhost:11434');
  await page.getByTestId('provider-local-diagnostics-run').click();

  const urlStep = page.getByTestId('local-diagnostic-url');
  await expect(urlStep).toHaveAttribute('data-status', 'error');
  await expect(urlStep).toContainText('Адрес не разобран');

  await expect(page.getByTestId('local-diagnostic-fix')).toContainText('http://localhost:11434');
});
