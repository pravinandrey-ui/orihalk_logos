import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';

/**
 * Рабочее место вкладки: два разных «продолжить».
 *
 * F5 / перезагрузка вкладки — тот же раздел, та же книга, та же глава (сессия в
 * `sessionStorage` жива). Новый запуск приложения — «Книги»: книга не
 * открывается сама (это проверяет `smoke.spec.ts`, здесь — книга из сессии,
 * которой больше нет).
 */
const BOOK: BookFixture = {
  id: 'session-book',
  title: 'Журнал смотрителя',
  genre: 'Мистика',
  synopsis: 'Смотритель записывает то, чего не было.',
  chapters: [
    {
      id: 'session-ch-1',
      number: 1,
      title: 'Ночная смена',
      plan: 'Смотритель уходит в подвал.',
      content: 'Маяк включился сам, хотя смотритель спал.',
    },
    {
      id: 'session-ch-2',
      number: 2,
      title: 'Пустой причал',
      plan: 'Утром на причале нет лодок.',
      content: 'Второй текст: на причале только соль.',
    },
  ],
};

test('F5 возвращает ту же главу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('chapter-tree').getByText('Пустой причал').click();
  await expect(page.getByTestId('chapter-rich-editor')).toContainText('Второй текст');

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });

  // Рабочая зона открылась сама и показывает именно ту главу, а не первую.
  await expect(page.getByTestId('action-bar')).toBeVisible();
  await expect(page.getByTestId('chapter-rich-editor')).toContainText('Второй текст');
});

test('F5 возвращает тот же раздел', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  const bibleHeading = page.getByRole('heading', { name: /Библия мира книги/ });
  await expect(bibleHeading).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });

  // Раздел восстановлен из сессии, а не сброшен на «Написание».
  await expect(bibleHeading).toBeVisible();
  await expect(page.getByTestId('action-bar')).toHaveCount(0);
});

test('книга из сессии удалена — открываются «Книги» без ошибки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  // Сессия смотрит на книгу, которой в хранилище нет: восстановлению нечего
  // открывать, и это не ошибка — автор попадает в список книг.
  await page.addInitScript(
    key =>
      window.sessionStorage.setItem(
        key as string,
        JSON.stringify({ tab: 'workspace', bookId: 'book-removed', chapterId: 'session-ch-1' })
      ),
    STORAGE_KEYS.workspaceSession
  );
  await gotoApp(page);

  await expect(page.getByRole('heading', { name: 'Мои книги и рассказы' })).toBeVisible();
  await expect(page.getByTestId('action-bar')).toHaveCount(0);
  // Список обычный: книга на месте и открывается карточкой.
  await expect(page.getByTestId(`project-card-${BOOK.id}`)).toBeVisible();
});
