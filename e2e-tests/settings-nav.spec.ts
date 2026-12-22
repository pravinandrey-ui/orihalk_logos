import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Навигатор настроек и поиск по реестру.
 *
 * Настройки живут в четырёх местах, и раньше их искали перебором. Теперь слева
 * разделы, справа только активный, а поиск отвечает «где это лежит» и «куда
 * ведёт». Проверяем: разделы переключаются (и старый `data-testid` секции жив),
 * поиск находит карточку по слову из описания, `/` фокусирует поле, `Esc` чистит.
 */

const BOOK: BookFixture = {
  id: 'settings-nav-book',
  title: 'Настройки и навигатор',
  genre: 'Проза',
  synopsis: 'Книга для проверки навигатора настроек.',
  chapters: [{ id: 'settings-nav-ch-1', number: 1, title: 'Пролог', plan: '', content: 'Тихий вечер.' }],
};

async function openSettings(page: Parameters<typeof gotoApp>[0]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-tab-settings').click();
  // Раздел грузится отдельным чанком: до его прихода в контенте стоит
  // «Загрузка раздела…», поэтому ждём навигатор с запасом по времени, а не
  // пять секунд по умолчанию (на параллельном прогоне чанк приходит позже).
  await expect(page.getByTestId('settings-nav')).toBeVisible({ timeout: 20_000 });
}

test('навигатор показывает только активный раздел и сохраняет адреса секций', async ({ page }) => {
  await openSettings(page);

  // По умолчанию — интерфейс: карточки на месте.
  await expect(page.getByTestId('settings-interface')).toBeVisible();
  await expect(page.getByTestId('appearance-settings')).toBeVisible();
  // Других разделов на экране нет — в этом и экономия.
  await expect(page.getByTestId('settings-storage')).toHaveCount(0);

  // Переключение: адрес секции (`settings-<section>`) переезжает вместе с нами —
  // на него опираются deep-link и палитра команд.
  await page.getByTestId('settings-nav-storage').click();
  await expect(page.getByTestId('settings-storage')).toBeVisible();
  await expect(page.getByTestId('mirror-settings')).toBeVisible();
  await expect(page.getByTestId('settings-interface')).toHaveCount(0);

  // «Для опытных» — встроенные под-вкладки помощников, а не отдельная вкладка шапки.
  await page.getByTestId('settings-nav-advanced').click();
  await expect(page.getByRole('tab', { name: 'Помощники' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Сценарии работы' })).toBeVisible();
});

test('поиск находит настройку и ведёт туда, где она живёт', async ({ page }) => {
  await openSettings(page);

  const search = page.getByTestId('settings-search-input');

  // Якорь: «шрифт» находит карточку редактора и оставляет нас в её разделе.
  await search.fill('шрифт');
  await page.getByTestId('settings-search-result-editor').click();
  await expect(page.getByTestId('settings-interface')).toBeVisible();
  await expect(page.getByTestId('editor-settings')).toBeVisible();
  await expect(page.getByTestId('editor-font-family')).toBeVisible();
  await expect(page.getByTestId('settings-search-results')).toHaveCount(0);

  // Команда: «таймаут» находит карточку ключей, но она живёт в диалоге — раздел
  // не подменяется, открывается сам диалог (второго экземпляра ключей нет).
  await search.fill('таймаут');
  await expect(page.getByTestId('settings-search-result-api-keys')).toBeVisible();
  await page.getByTestId('settings-search-result-api-keys').click();
  await expect(page.getByRole('dialog', { name: 'Ключи и модели API' })).toBeVisible();
  await expect(page.getByTestId('settings-search-results')).toHaveCount(0);
});

/**
 * «Статистика токенов» обещает статистику — её и открывает. Раньше запись вела в
 * карточку ключей: подпись говорила одно, маршрут делал другое.
 */
test('«Статистика токенов» открывает статистику, а не ключи', async ({ page }) => {
  await openSettings(page);

  await page.getByTestId('settings-search-input').fill('статистика');
  await page.getByTestId('settings-search-result-api-stats').click();
  await expect(page.getByRole('dialog', { name: 'Расход ИИ' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Ключи и модели API' })).toHaveCount(0);
});

test('`/` фокусирует поиск, `Esc` очищает запрос', async ({ page }) => {
  await openSettings(page);

  await page.keyboard.press('/');
  const search = page.getByTestId('settings-search-input');
  await expect(search).toBeFocused();

  await page.keyboard.type('тема');
  await expect(page.getByTestId('settings-search-result-appearance')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
});

/**
 * Один владелец `Ctrl/Cmd+K` — глобальная палитра. Раньше страница настроек
 * ловила ту же клавишу и уводила фокус в поиск, поэтому открывались оба
 * интерфейса сразу. Поиск настроек — только `/`.
 */
test('Ctrl+K на настройках открывает только палитру и не трогает фокус поиска', async ({
  page,
}) => {
  await openSettings(page);
  const search = page.getByTestId('settings-search-input');
  await expect(search).not.toBeFocused();

  await page.keyboard.press('Control+k');

  const palette = page.getByRole('dialog', { name: 'Поиск и команды' });
  await expect(palette).toBeVisible();
  await expect(search).not.toBeFocused();
  // Фокус ушёл в поле палитры, а не в скрытый поиск настроек.
  const focusId = await page.evaluate(
    () => (document.activeElement as HTMLElement | null)?.getAttribute('data-testid') ?? ''
  );
  expect(focusId).not.toBe('settings-search-input');
  await expect(palette.getByPlaceholder(/Поиск глав, агентов/)).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(palette).toHaveCount(0);

  // `/` по-прежнему фокусирует поиск настроек.
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
});
