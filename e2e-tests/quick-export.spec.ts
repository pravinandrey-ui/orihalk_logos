import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { BookFixture, gotoApp, seedBook } from './fixtures/book';
import { openRadixMenu } from './helpers/radixMenu';

/**
 * Быстрый экспорт рукописи с карточки книги в «Проектах»: меню из четырёх
 * форматов (TXT/HTML/FB2/EPUB), дисклеймер про расширенный мастер и пункт
 * «Открыть мастер…». Клик по формату инициирует скачивание файла.
 */

const BOOK: BookFixture = {
  id: 'quick-export-1',
  title: 'Чёрный маяк',
  genre: 'Мистический детектив',
  synopsis: 'Смотритель маяка исчезает в ночь шторма.',
  chapters: [
    {
      id: 'ch-1',
      number: 1,
      title: 'Маяк',
      content: 'Первый абзац главы.\n\nВторой абзац главы.',
    },
  ],
};

/** Приложение стартует в рабочей зоне — открываем список проектов. */
async function openProjects(page: Page): Promise<void> {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
}

test('быстрый экспорт с карточки: форматы и дисклеймер', async ({ page }) => {
  await seedBook(page, BOOK);
  await openProjects(page);

  await page.getByRole('button', { name: 'Экспорт' }).click();

  const menu = page.getByTestId('quick-export-menu');
  await expect(menu).toBeVisible();

  await expect(page.getByRole('menuitem', { name: 'Текст (.txt)' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'HTML (.html)' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'FB2 (.fb2)' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'EPUB (.epub)' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'DOCX (.docx)' })).toBeVisible();

  await expect(page.getByTestId('quick-export-disclaimer')).toContainText(
    'Это быстрый экспорт рукописи'
  );
  await expect(
    page.getByRole('menuitem', { name: 'Открыть «Загрузить или сохранить»…' })
  ).toBeVisible();
});

test('завершённость книги — пункт меню карточки, без сводки и аудита', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await openProjects(page);

  const card = page.getByTestId(`project-card-${BOOK.id}`);
  const completedBadge = page.getByTestId(`project-completed-${BOOK.id}`);
  await expect(completedBadge).toHaveCount(0);

  // Меню открываем через `openRadixMenu`: после закрытия соседнего слоя указатель
  // остаётся на триггере, и Radix получает `pointerdown` «наружу» в тот же кадр.
  const menu = await openRadixMenu(page, `project-more-${BOOK.id}`);
  // Редкие действия живут в одном меню: обложка переехала сюда с футера.
  await expect(menu.getByRole('menuitem', { name: /Обложка книги/ })).toBeVisible();
  // Мастер переноса — в «Экспорте»: в меню «…» второго входа нет (одно
  // действие = один вход), зато копия книги живёт здесь.
  await expect(menu.getByRole('menuitem', { name: /Открыть мастер/ })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: /Сделать копию/ })).toBeVisible();
  await menu.getByRole('menuitem', { name: 'Отметить завершённой' }).click();
  await expect(completedBadge).toBeVisible();

  // Обратное действие — тот же пункт: отметка не «награда», а решение автора.
  // Radix держит `pointer-events: none` на `body` до конца анимации закрытия:
  // без этого ожидания второй клик уходит в `body` и меню не открывается.
  await expect(page.locator('body')).not.toHaveCSS('pointer-events', 'none');
  // И сам закрывающийся слой обязан уйти из DOM: пока он жив, его
  // `pointerdown`-«снаружи» гасит только что открытое меню, и второй вход
  // молча ничего не делает.
  await expect(page.getByRole('menu')).toHaveCount(0);

  await page.getByTestId(`project-more-${BOOK.id}`).click();
  const again = page.getByRole('menu');
  await expect(again).toBeVisible();
  await again.getByRole('menuitem', { name: 'Снять отметку завершённости' }).click();
  await expect(completedBadge).toHaveCount(0);
  await expect(card).toBeVisible();
});

test('быстрый экспорт скачивает рукопись в .txt', async ({ page }) => {
  await seedBook(page, BOOK);
  await openProjects(page);

  await page.getByRole('button', { name: 'Экспорт' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Текст (.txt)' }).click(),
  ]);

  expect(download.suggestedFilename()).toContain('Чёрный_маяк');
  expect(download.suggestedFilename()).toContain('.txt');
});

test('быстрый экспорт скачивает DOCX', async ({ page }) => {
  await seedBook(page, BOOK);
  await openProjects(page);

  await page.getByRole('button', { name: 'Экспорт' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'DOCX (.docx)' }).click(),
  ]);

  expect(download.suggestedFilename()).toContain('Чёрный_маяк');
  expect(download.suggestedFilename()).toContain('.docx');
});
