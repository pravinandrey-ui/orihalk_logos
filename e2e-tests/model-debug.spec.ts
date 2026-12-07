import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Режим отладки моделей: вход в настройках и пустая очередь проб.
 *
 * Что держим: карточка — экспертный элемент в разделе «Подключение»; главный
 * тумблер и чек-лист агентов сохраняются как настройка устройства (после
 * перезагрузки отметки на месте), а очередь проб — сессия: пока агентов не
 * запускали, диалог честно говорит «Пока проб нет».
 */

const BOOK: BookFixture = {
  id: 'model-debug-book',
  title: 'Отладка на реальных данных',
  genre: 'Проза',
  synopsis: 'Книга для проверки режима отладки моделей.',
  chapters: [{ id: 'md-ch-1', number: 1, title: 'Пролог', plan: '', content: 'Текст главы.' }],
};

async function openServiceSection(page: import('@playwright/test').Page) {
  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByTestId('settings-nav-service').click();
  await expect(page.getByTestId('settings-service')).toBeVisible();
}

test('режим отладки включается в настройках, очередь проб пуста, отметки переживают перезагрузку', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await openServiceSection(page);

  const card = page.getByTestId('settings-card-model-debug');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Результат выбранных агентов не записывается в книгу');

  // Пока режим выключен, чек-лист недоступен: «выключено» — это не «не работает»,
  // а «агенты пишут как обычно».
  const toggle = page.getByTestId('model-debug-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('model-debug-agent-bibleCompactor').getByRole('checkbox')).toBeDisabled();

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');

  const compactor = page.getByTestId('model-debug-agent-bibleCompactor').getByRole('checkbox');
  await compactor.click();
  await expect(compactor).toBeChecked();

  // Очередь проб — сессия: агентов ещё не запускали, поэтому она пуста, и диалог
  // говорит это прямо, а не показывает пустую панель.
  await page.getByTestId('model-debug-open-probes').click();
  await expect(page.getByTestId('model-debug-dialog')).toBeVisible();
  await expect(page.getByTestId('debug-probes-empty')).toContainText('Пока проб нет');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('model-debug-dialog')).toHaveCount(0);

  // Настройка устройства: после перезагрузки тумблер и отметка агента на месте.
  await page.reload();
  await openServiceSection(page);
  await expect(page.getByTestId('model-debug-toggle')).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByTestId('model-debug-agent-bibleCompactor').getByRole('checkbox')
  ).toBeChecked();
});
