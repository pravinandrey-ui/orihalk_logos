import { expect, test } from './fixtures/app';
import { type Locator, type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openRadixMenu, pickMenuItem } from './helpers/radixMenu';
import { BOOK_SCHEMA_VERSION } from '../src/data/bookSchema';

/**
 * Переименование книги — из карточки списка «Книги».
 *
 * В шапке рабочей зоны входа больше нет: блок названия живёт в
 * `hidden lg:flex phone:flex`, и на 768–1023 px (окно автора, открытые DevTools)
 * его просто не видно. Поэтому правка переехала туда, где книга и так лежит
 * списком: «⋯» карточки → «Переименовать…» → инлайн-поле вместо названия.
 *
 * Проверяем следствия, а не только поле: название уезжает в индекс книг
 * (карточка), в шапку открытой книги и в `meta.json` в OPFS. `Book.id` при этом
 * не меняется, иначе переехали бы папка OPFS, RAG-снимок и журнал версий главы.
 * Ширина 900 — ровно та, на которой прежний вход был невидим.
 */

const BOOK: BookFixture = {
  id: 'book-rename-1',
  title: 'Тихий дом',
  genre: 'Мистика',
  synopsis: 'Книга, название которой правят из карточки.',
  chapters: [
    {
      id: 'book-rename-ch-1',
      number: 1,
      title: 'Пролог',
      content: 'Маяк включился сам, хотя смотритель спал.',
    },
  ],
};

const DRAFT: BookFixture = {
  id: 'book-rename-draft',
  title: 'Черновик мастера',
  genre: 'Мистика',
  synopsis: '',
  // Актуальная схема и форма — как у книги, которую уже сохранило приложение:
  // иначе первое открытие перештампует документ и пересоберёт индекс без
  // метки черновика, которая в этом сиде живёт только в индексе.
  schemaVersion: BOOK_SCHEMA_VERSION,
  form: 'novel',
  chapters: [{ id: 'book-rename-draft-ch-1', number: 1, title: 'Глава 1', content: '' }],
  // Метка черновика живёт в индексе книг — её и читает карточка.
  wizardDraftBadge: { step: 1, savedAt: Date.now() },
};

/**
 * `meta.json` книги в OPFS: шапка на диске, без чтения всего документа.
 *
 * До первой записи каталога книги ещё нет — это не ошибка теста, а состояние
 * «зеркало пока не писало»: возвращаем `null`, чтобы `expect.poll` дождался
 * записи, а не падал на первом же `NotFoundError`.
 */
async function readMirrorMetaTitle(page: Page, bookId: string): Promise<string | null> {
  return page.evaluate(async (id: string) => {
    try {
      const root = await navigator.storage.getDirectory();
      const mirror = await root.getDirectoryHandle('orichalc-logos');
      const dir = await mirror.getDirectoryHandle(id);
      const file = await dir.getFileHandle('meta.json');
      const text = await (await file.getFile()).text();
      return (JSON.parse(text) as { title?: string }).title ?? null;
    } catch {
      return null;
    }
  }, bookId);
}

/** Приложение стартует в рабочей зоне — открываем список книг. */
async function openBooks(page: Page, bookId: string): Promise<void> {
  await page.getByRole('button', { name: 'К списку книг' }).click();
  // «Книги» — ленивый чанк: первый вход в холодном прогоне платит за его сборку,
  // поэтому ждём карточку, а не один кадр после клика.
  await expect(page.getByTestId(`project-card-${bookId}`)).toBeVisible({ timeout: 30_000 });
}

/** «⋯» → «Переименовать…»: меню закрывается, на месте названия — поле. */
async function startRename(page: Page, bookId: string): Promise<Locator> {
  await pickMenuItem(page, `project-more-${bookId}`, `project-rename-${bookId}`);
  const input = page.getByTestId(`project-title-input-${bookId}`);
  await expect(input).toBeVisible();
  return input;
}

test('Enter в карточке переименовывает книгу, карточку и файл в OPFS', async ({ page }) => {
  // 900×800 — окно автора: прежний вход в шапке здесь не виден вовсе.
  await page.setViewportSize({ width: 900, height: 800 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openBooks(page, BOOK.id);

  const input = await startRename(page, BOOK.id);
  await input.fill('Тихий дом у моря');
  await input.press('Enter');

  // Поле закрылось, название в карточке — новое. Цепляемся за карточку по id:
  // список сортируется по `updatedAt`, и запись уезжает наверх.
  await expect(page.getByTestId(`project-title-input-${BOOK.id}`)).toHaveCount(0);
  await expect(page.getByTestId(`project-title-${BOOK.id}`)).toHaveText('Тихий дом у моря');
  await expect(page.getByTestId(`project-card-${BOOK.id}`)).toContainText('Тихий дом у моря');

  // Открываем книгу: название в шапке берётся из того же документа. Ширина —
  // та, на которой шапка название показывает. Подпись главного действия точная:
  // «Открыть» есть ещё у обложки («Открыть обложку книги»), и подстрока поймала
  // бы обе кнопки.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByTestId(`project-card-${BOOK.id}`)
    .getByRole('button', { name: /^(Продолжить|Открыть)$/ })
    .click();
  await expect(page.getByTestId('header-book-title')).toHaveText('Тихий дом у моря');

  // Шапка файла на диске: запись зеркала идёт с задержкой — ждём результат.
  await expect
    .poll(() => readMirrorMetaTitle(page, BOOK.id), { timeout: 20_000 })
    .toBe('Тихий дом у моря');
});

test('Escape отменяет правку названия в карточке', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openBooks(page, BOOK.id);

  const input = await startRename(page, BOOK.id);
  await input.fill('Это имя не сохранится');
  await input.press('Escape');

  await expect(page.getByTestId(`project-title-input-${BOOK.id}`)).toHaveCount(0);
  await expect(page.getByTestId(`project-title-${BOOK.id}`)).toHaveText(BOOK.title);
});

test('пустое название остаётся в правке с инлайновой ошибкой', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openBooks(page, BOOK.id);

  const input = await startRename(page, BOOK.id);
  await input.fill('');
  await input.press('Enter');

  // Пустое имя не пишется: поле остаётся на месте и говорит словами, что не так.
  await expect(page.getByTestId(`project-title-input-${BOOK.id}`)).toBeVisible();
  await expect(page.getByTestId(`project-title-input-${BOOK.id}`)).toHaveAttribute(
    'aria-invalid',
    'true'
  );
  await expect(page.getByTestId(`project-title-error-${BOOK.id}`)).toContainText(
    'Название не может быть пустым'
  );

  // Правка продолжается с того же места: ввод имени сохраняет книгу.
  await input.fill('Всё-таки имя');
  // Поле могло закрыться по blur между fill и Enter: жмём клавишей страницы,
  // а не detached element handle — иначе тест ловит гонку перемонтирования.
  await page.keyboard.press('Enter');
  await expect(page.getByTestId(`project-title-${BOOK.id}`)).toHaveText('Всё-таки имя');
});

test('у черновика мастера пункт переименования выключен с причиной', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await seedBook(page, DRAFT);
  await gotoApp(page);
  await openBooks(page, DRAFT.id);

  const menu = await openRadixMenu(page, `project-more-${DRAFT.id}`);
  const item = menu.getByTestId(`project-rename-${DRAFT.id}`);
  await expect(item).toBeDisabled();
  // Выключенный пункт без причины читается как поломка.
  await expect(item).toContainText('Название задаёт мастер настройки');
});
