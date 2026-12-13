import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Суточная копия всего пространства в папке автора.
 *
 * Системный выбор каталога Playwright не открывает, поэтому сама запись в папку
 * остаётся на ручную проверку. Проверяем то, что ломается тихо: карточка в
 * «Сохранности» есть, статус говорит правду о папке (выбрана она или браузер её
 * вообще не даёт), а «Восстановить из папки» недоступно, пока копий нет — иначе
 * диалог предлагал бы восстановить пустоту.
 */

const BOOK: BookFixture = {
  id: 'copy-book-1',
  title: 'Копия пространства',
  genre: 'Проза',
  synopsis: 'Книга для проверки суточной копии в папку.',
  chapters: [
    { id: 'copy-ch-1', number: 1, title: 'Глава первая', plan: '', content: 'Начало.' },
  ],
};

test('карточка суточной копии говорит правду о папке', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  // Настройки открываются на «Интерфейсе»: раздел выбирается явно, а не по
  // порядку карточек в разметке.
  await page
    .getByRole('navigation', { name: 'Разделы настроек' })
    .getByRole('button', { name: 'Сохранение и копии' })
    .click();

  const card = page.getByTestId('workspace-copy-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Копия всего пространства');
  // Обещание названо числом: «последние 7», а не «несколько».
  await expect(card).toContainText('последние 7');

  // Папка либо не выбрана, либо браузер её не даёт — третьего честного ответа нет.
  const status = page.getByTestId('workspace-copy-status');
  await expect(status).toBeVisible();
  await expect(status).toHaveText(/Папка не выбрана|не даёт выбрать папку/);

  // Тумблер на месте: без него страховку не включить.
  await expect(page.getByTestId('workspace-copy-toggle')).toBeVisible();

  // Копий нет — восстанавливать нечего, и кнопка это честно показывает.
  await expect(page.getByTestId('workspace-copy-restore')).toBeDisabled();
});
