import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';
import { seedEditorPrefs } from './fixtures/editor';

/**
 * Раздел «Настройки» — шестая вкладка шапки.
 *
 * Здесь живёт то, что относится к приложению целиком: вид текста, счётчики
 * объёма, журнал ошибок и сервисные входы. Проверяем две вещи, которые легко
 * сломать: настройки интерфейса **переехали** (в «Деталях» вкладки «Интерфейс»
 * больше нет), и режим редактора, выбранный здесь, действует в рабочей зоне без
 * перезагрузки страницы.
 */

const BOOK: BookFixture = {
  id: 'settings-book',
  title: 'Настройки и редактор',
  genre: 'Проза',
  synopsis: 'Книга для проверки раздела «Настройки».',
  chapters: [
    { id: 'settings-ch-1', number: 1, title: 'Пролог', plan: '', content: 'Тихий вечер.' },
  ],
};

test('раздел «Настройки» содержит интерфейс, журнал и сервисные входы', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();

  // Активный раздел — «Интерфейс»: карточки оформления, редактора, уведомлений и
  // объёма. Остальные разделы не отрисованы вовсе (в этом и экономия навигатора).
  await expect(page.getByTestId('appearance-settings')).toBeVisible();
  await expect(page.getByTestId('editor-settings')).toBeVisible();
  await expect(page.getByTestId('volume-counters-settings')).toBeVisible();
  await expect(page.getByTestId('issue-notify-settings')).toBeVisible();
  await expect(page.getByTestId('error-log-panel')).toHaveCount(0);

  // «Подключение» — только проброс существующих входов.
  await page.getByTestId('settings-nav-service').click();
  await expect(page.getByTestId('settings-service')).toBeVisible();
  await expect(page.getByTestId('settings-open-api')).toContainText('Ключи и модели API');

  // «Сохранение и копии» — зеркало, копия пространства и переехавший сюда
  // «Импорт и экспорт».
  await page.getByTestId('settings-nav-storage').click();
  await expect(page.getByTestId('settings-storage')).toBeVisible();
  await expect(page.getByTestId('settings-open-transfer')).toContainText('Импорт и экспорт');

  // Журнал ошибок живёт в своём разделе.
  await page.getByTestId('settings-nav-errors').click();
  await expect(page.getByTestId('error-log-panel')).toBeVisible();

  // Версия видна сразу в шапке раздела, история релизов — в «О приложении».
  // Проверяем форму `vX.Y.Z`, а не конкретный номер: иначе каждый релиз ломает тест.
  await expect(page.getByTestId('settings-version-badge')).toHaveText(/^v\d+\.\d+\.\d+$/);
  await page.getByTestId('settings-nav-about').click();
  await expect(page.getByTestId('settings-about')).toBeVisible();
  await expect(page.getByTestId('app-version')).toContainText('Орихалк Логос');
  await expect(page.getByTestId('app-releases')).toContainText('текущая');

  // Правовой блок: лицензия названа, оба входа (исходники и текст лицензии) —
  // настоящие ссылки. «Коммерческой лицензии» здесь больше нет: Apache-2.0
  // разрешает закрытое использование сама, продаётся услуга поддержки.
  const licenseRow = page.getByTestId('app-license');
  await expect(licenseRow).toContainText('Apache-2.0');
  await expect(licenseRow.getByRole('link')).toHaveCount(2);
  await expect(licenseRow.getByRole('link', { name: 'текст лицензии' })).toHaveAttribute(
    'href',
    /LICENSE$/
  );
  // Ссылка ведёт на копию уведомлений в сборке; формулировка — про лицензии
  // зависимостей и шрифтов (OFL-1.1 требует ехать вместе со шрифтами).
  await expect(page.getByTestId('app-support')).toContainText(
    'лицензии зависимостей и шрифтов'
  );
});

test('«Что нового»: раскрыт только текущий релиз, остальные — по клику', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  // История релизов живёт в разделе «О приложении».
  await page.getByTestId('settings-nav-about').click();

  const releases = page.getByTestId('app-releases');
  await expect(releases).toBeVisible();

  // Счётчик релизов — согласованная форма, а не «6 релизов» при любом числе.
  await expect(page.getByTestId('app-version')).toContainText('релизов');

  // Аккордеон: раскрыт ровно один релиз — текущий; пометка «текущая» видна всегда.
  const toggles = releases.locator('button[aria-expanded]');
  const total = await toggles.count();
  expect(total).toBeGreaterThan(1);
  await expect(releases.locator('button[aria-expanded="true"]')).toHaveCount(1);
  await expect(releases.getByText('текущая')).toBeVisible();

  // Пункты текущего релиза видны, у свёрнутого — нет.
  const currentToggle = releases.locator('button[aria-expanded="true"]');
  await expect(currentToggle).toBeVisible();
  await expect(releases).toContainText('Рамка текста главы невидима');

  // Клик по свёрнутому релизу раскрывает его: строки независимы, но по
  // умолчанию открыта только текущая.
  const other = toggles.filter({ hasNotText: 'текущая' }).first();
  await other.click();
  await expect(releases.locator('button[aria-expanded="true"]')).toHaveCount(2);
  const expandedOther = releases.locator('button[aria-expanded="true"]').filter({ hasNotText: 'текущая' });
  await expect(expandedOther).toHaveCount(1);
});

test('разделы «Подключение», «Журнал ошибок» и «О приложении» открываются по одному', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();

  // Длинной прокрутки больше нет: показывается ровно один раздел, а адрес
  // секции (`settings-<section>`) остаётся — на нём держатся deep-link и e2e.
  await page.getByTestId('settings-nav-service').click();
  await expect(page.getByTestId('settings-service')).toBeVisible();
  await expect(page.getByTestId('settings-errors')).toHaveCount(0);

  await page.getByTestId('settings-nav-errors').click();
  await expect(page.getByTestId('settings-errors')).toBeVisible();
  await expect(page.getByTestId('settings-service')).toHaveCount(0);

  await page.getByTestId('settings-nav-about').click();
  await expect(page.getByTestId('settings-about')).toBeVisible();
  await expect(page.getByTestId('settings-errors')).toHaveCount(0);
});

test('тема переключается из карточки «Оформление» и применяется сразу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();

  const theme = page.getByRole('group', { name: 'Тема оформления' });
  await expect(theme).toBeVisible();

  await theme.getByRole('button', { name: 'Тёмная' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);

  await theme.getByRole('button', { name: 'Светлая' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('в «Деталях» больше нет вкладки «Интерфейс»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();

  // Вкладки раздела — не кнопки, а `tab` в `tablist`.
  await expect(page.getByRole('tab', { name: 'Агенты', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Интерфейс', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('volume-counters-settings')).toHaveCount(0);
});

test('режим редактора из Настроек действует в рабочей зоне сразу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  // По умолчанию — WYSIWYG: разметка не видна, поле — contenteditable.
  await expect(page.getByTestId('chapter-rich-editor')).toBeVisible();

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  const modeGroup = page.getByRole('group', { name: 'Режим показа текста' });
  await expect(modeGroup.getByRole('button', { name: 'Стили (курсив, цитаты)' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await modeGroup.getByRole('button', { name: 'Разметка видна' }).click();

  // Возвращаемся в рабочую зону: режим применился без перезагрузки.
  await page.getByRole('navigation').getByRole('button', { name: 'Написание', exact: true }).click();
  await expect(page.getByPlaceholder(/Начните писать текст главы/)).toBeVisible();
  await expect(page.getByTestId('chapter-rich-editor')).toHaveCount(0);
});

test('панель форматирования: одна кнопка `#`, она же переключает свёрнутость', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  // Свёрнутый рейл: одна кнопка `#`, кнопок марок нет.
  const toggle = page.getByTestId('format-rail-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('editor-format-bold')).toHaveCount(0);

  // Разворачиваем: та же кнопка в том же месте, марки появились.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('editor-format-bold')).toBeVisible();

  // В Настройках сегмента положения панели больше нет — только свёрнутость.
  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Положение панели форматирования' })).toHaveCount(0);
  await expect(page.getByTestId('format-rail-collapsed')).toBeVisible();
});
