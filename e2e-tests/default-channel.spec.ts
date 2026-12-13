import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * «Канал по умолчанию» живёт в «Деталях → Пайплайны».
 *
 * Настройка одна и глобальная: с неё стартуют новые этапы, мастер книги и
 * служебные агенты. Вход из «Настроек» не потерян — поиск и «Тонкая настройка»
 * ведут на ту же вкладку, поэтому проверяем именно этот путь. Уже настроенные
 * этапы книг настройка не переписывает — рядом стоит честная подпись.
 */

const BOOK: BookFixture = {
  id: 'default-channel-book',
  title: 'Канал по умолчанию',
  genre: 'Проза',
  synopsis: 'Книга для проверки сегмента канала.',
  chapters: [{ id: 'channel-ch-1', number: 1, title: 'Пролог', plan: '', content: 'Тихий вечер.' }],
};

test('канал по умолчанию открывается из настроек и переключает API/чат', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByTestId('settings-nav-advanced').click();

  // Понятие не потеряно: запись «Канал по умолчанию» ведёт в «Пайплайны».
  const entry = page.getByTestId('settings-entry-default-channel');
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('Канал по умолчанию');
  await entry.getByRole('button').first().click();
  await expect(page.getByRole('tab', { name: 'Пайплайны' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  const card = page.getByTestId('pipelines-default-channel');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Канал по умолчанию');
  await expect(card).toContainText('Уже настроенные этапы книг не меняются');

  const api = card.getByRole('button', { name: 'API', exact: true });
  const chat = card.getByRole('button', { name: 'Внешний чат', exact: true });

  await api.click();
  await expect(api).toHaveAttribute('aria-pressed', 'true');
  await expect(chat).toHaveAttribute('aria-pressed', 'false');

  await chat.click();
  await expect(chat).toHaveAttribute('aria-pressed', 'true');
  await expect(api).toHaveAttribute('aria-pressed', 'false');
});
