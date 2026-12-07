import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

/**
 * Поиск и замена в редакторе главы.
 *
 * `Cmd/Ctrl+F` открывает панель в потоке (она не перекрывает абзацы), счётчик
 * показывает «N из M», стрелки ходят по совпадениям, «Заменить всё» правит текст
 * через единственный путь записи (`updateChapterContent`), `Esc` закрывает панель
 * и возвращает фокус в текст.
 */

const BOOK: BookFixture = {
  id: 'editor-search-book',
  title: 'Поиск в главе',
  genre: 'Проза',
  synopsis: 'Книга для проверки поиска и замены в редакторе.',
  chapters: [
    {
      id: 'search-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Маяк светит.\n\nМаяк молчит.\n\nИ снова маяк в тумане.',
    },
  ],
};

test('Cmd/Ctrl+F находит совпадения, заменяет все и закрывается по Esc', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup' });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const field = page.getByPlaceholder(/Начните писать текст главы/);
  await expect(field).toBeVisible();

  // Панели нет, пока её не позвали.
  await expect(page.getByTestId('editor-search')).toHaveCount(0);

  await field.click();
  await page.keyboard.press('ControlOrMeta+f');

  const panel = page.getByTestId('editor-search');
  await expect(panel).toBeVisible();
  // Курсор сразу в поле поиска — это то, чего ждут от Ctrl+F.
  await expect(page.getByTestId('editor-search-input')).toBeFocused();

  // Три «маяк» в тексте, поиск без учёта регистра.
  await page.getByTestId('editor-search-input').fill('маяк');
  await expect(page.getByTestId('editor-search-counter')).toHaveText('1 из 3');

  await panel.getByRole('button', { name: 'Следующее совпадение' }).click();
  await expect(page.getByTestId('editor-search-counter')).toHaveText('2 из 3');

  // Enter — тоже «следующее», Shift+Enter — предыдущее.
  await page.getByTestId('editor-search-input').press('Enter');
  await expect(page.getByTestId('editor-search-counter')).toHaveText('3 из 3');
  await page.getByTestId('editor-search-input').press('Shift+Enter');
  await expect(page.getByTestId('editor-search-counter')).toHaveText('2 из 3');

  // Замена всех совпадений идёт через запись текста главы.
  await page.getByTestId('editor-search-replacement').fill('порт');
  await page.getByTestId('editor-search-replace-all').click();

  await expect(field).toHaveValue('порт светит.\n\nпорт молчит.\n\nИ снова порт в тумане.');
  await expect(page.getByTestId('editor-search-counter')).toHaveText('нет совпадений');
  await expect(page.getByTestId('editor-search-replace-all')).toBeDisabled();

  // Esc закрывает панель и возвращает фокус в текст.
  await page.getByTestId('editor-search-input').press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(field).toBeFocused();
});
