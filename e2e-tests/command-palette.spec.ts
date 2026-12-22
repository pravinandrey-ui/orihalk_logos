import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Палитра «Поиск и команды» (`Ctrl/Cmd+K`).
 *
 * Палитра — второй вход в те же действия, что и кнопки приложения, поэтому
 * проверяем не отдельные строки, а три вещи, которые легко сломать:
 *  1. «Создать книгу» есть ровно одной строкой (группы «Действия» и «Настройки
 *     и сервис» разведены по смыслу, дублей нет);
 *  2. выбор строки доводит до результата — открывается мастер книги;
 *  3. тумблеры темы и режима редактора называют **текущее** состояние;
 *  4. карточки страницы настроек приходят из реестра и ведут к себе, а не к
 *     началу страницы.
 */

const BOOK: BookFixture = {
  id: 'palette-book',
  title: 'Палитра',
  genre: 'Проза',
  synopsis: 'Книга для проверки палитры команд.',
  chapters: [{ id: 'palette-ch-1', number: 1, title: 'Пролог', content: 'Тихий вечер.' }],
};

async function openPalette(page: Page): Promise<void> {
  await page.keyboard.press('Control+k');
  await expect(page.getByPlaceholder(/Поиск глав, агентов/)).toBeVisible();
}

test('палитра открывает создание книги, и строка «Создать книгу» одна', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openPalette(page);

  // Группы на месте: работа с книгой и состояние приложения не смешаны.
  await expect(page.getByText('Действия', { exact: true })).toBeVisible();
  await expect(page.getByText('Настройки и сервис', { exact: true })).toBeVisible();

  const createBook = page.getByRole('option', { name: /Создать книгу/ });
  await expect(createBook).toHaveCount(1);
  await createBook.click();

  // Раздел «Книги» и выбор способа создания: команда дошла до списка книг.
  await expect(page.getByTestId('create-book-dialog')).toBeVisible();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();
  await expect(page.getByRole('heading', { name: 'Мастер настройки романа' })).toBeVisible();
});

test('тема из палитры применяется, а подпись показывает текущее состояние', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.locator('html')).not.toHaveClass(/dark/);

  // Быстрый цикл палитры проходит все шесть тем; подпись показывает текущую.
  const steps: Array<{ label: string; theme: string; dark: boolean; variant?: string }> = [
    { label: 'светлая', theme: 'paper', dark: false },
    { label: 'бумага', theme: 'contrast', dark: false },
    { label: 'контраст', theme: 'dark', dark: true },
    { label: 'тёмная', theme: 'slate', dark: true },
    { label: 'графит', theme: 'depth', dark: true, variant: 'depth' },
    { label: 'глубина', theme: 'light', dark: false, variant: 'classic' },
  ];
  for (const step of steps) {
    await openPalette(page);
    const option = page.getByRole('option', { name: new RegExp(`Тема: ${step.label}`) });
    await expect(option).toBeVisible();
    await option.click();
    if (step.dark) await expect(page.locator('html')).toHaveClass(/dark/);
    else await expect(page.locator('html')).not.toHaveClass(/dark/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', step.theme);
    if (step.variant) {
      await expect(page.locator('html')).toHaveAttribute('data-interface-variant', step.variant);
    }
  }
});

test('«Журнал ошибок» из палитры ведёт в «Настройки» к самой секции', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openPalette(page);
  await page.getByRole('option', { name: /Журнал ошибок/ }).click();

  // Открылись «Настройки», и секция журнала оказалась в зоне видимости.
  await expect(page.getByTestId('settings-version-badge')).toBeVisible();
  await expect(page.getByTestId('settings-errors')).toBeInViewport();
});

test('карточка настройки из палитры открывает свой раздел, а не «Интерфейс»', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await openPalette(page);
  // Строки карточек приходят из реестра настроек: ищем так же, как в поиске
  // страницы, — по слову из карточки, а не по её месту в раскладке.
  await page.keyboard.type('зеркало');
  await page.getByRole('option', { name: /Зеркало рукописи/ }).click();

  // Раздел и карточка выводятся из записи реестра: «Сохранение и копии» открыто,
  // «Интерфейса» на экране нет.
  await expect(page.getByTestId('settings-storage')).toBeVisible();
  await expect(page.getByTestId('settings-interface')).toHaveCount(0);
  await expect(page.getByTestId('mirror-settings')).toBeInViewport();
});
