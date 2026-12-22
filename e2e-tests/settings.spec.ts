import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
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
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();

  // Активный раздел — «Вид и чтение»: под-разделы открываются по одному,
  // начиная с темы. Остальные разделы не отрисованы вовсе.
  await expect(page.getByTestId('appearance-settings')).toBeVisible();
  await expect(page.getByTestId('editor-settings')).toHaveCount(0);
  await page.getByTestId('settings-interface-tab-reading').click();
  await expect(page.getByTestId('editor-settings')).toBeVisible();
  await page.getByTestId('settings-interface-tab-counters').click();
  await expect(page.getByTestId('volume-counters-settings')).toBeVisible();
  await page.getByTestId('settings-interface-tab-notify').click();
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
  await expect(page.getByTestId('settings-open-transfer')).toContainText('Загрузить или сохранить');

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

test('«Что нового»: текущий релиз и сводка предыдущей истории', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  // История релизов живёт в разделе «О приложении».
  await page.getByTestId('settings-nav-about').click();

  const releases = page.getByTestId('app-releases');
  await expect(releases).toBeVisible();
  await expect(page.getByTestId('app-version')).toContainText('текущий + сводка');

  // Текущий релиз раскрыт; архив не разворачивается в девяносто восемь строк.
  await expect(releases.locator('button[aria-expanded="true"]')).toHaveCount(1);
  await expect(releases.getByText('текущая')).toBeVisible();
  await expect(releases).toContainText('Создать книгу');

  const summary = page.getByTestId('app-release-history-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText('0.6.0–0.6.25');
  await expect(summary).toContainText('88–186');
  await expect(summary).toContainText('Конвейер и агенты');
  await expect(summary).toContainText('CHANGELOG');
});

test('разделы «Подключение», «Журнал ошибок» и «О приложении» открываются по одному', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();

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

test('тема переключается из витрины «Вид и чтение»: светлая, тёмная и «Глубина»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();

  const theme = page.getByRole('group', { name: 'Тема оформления' });
  await expect(theme).toBeVisible();
  // Все шесть тем — карточками с миниатюрами и полными подписями.
  await expect(theme.getByRole('button')).toHaveCount(6);
  for (const label of ['Светлая', 'Бумага', 'Контраст', 'Тёмная', 'Графит', 'Глубина']) {
    const card = theme.getByRole('button', { name: new RegExp(label) });
    await expect(card).toBeVisible();
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }

  await theme.getByRole('button', { name: 'Тёмная' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'classic');

  await theme.getByRole('button', { name: 'Светлая' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'classic');

  await theme.getByRole('button', { name: 'Глубина' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'depth');
});

test('«Глубина» — третья тема и сохраняется после перезагрузки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  await page.getByRole('group', { name: 'Тема оформления' }).getByRole('button', { name: 'Глубина' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'depth');

  await gotoApp(page);
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'depth');

  await page.getByTestId('app-tab-settings').click();
  await page.getByRole('group', { name: 'Тема оформления' }).getByRole('button', { name: 'Светлая' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await expect(page.locator('html')).toHaveAttribute('data-interface-variant', 'classic');
});

test('«Для опытных» живёт в настройках и не смешивается с интерфейсом', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();

  // Вкладки раздела — не кнопки, а `tab` в `tablist`.
  await expect(page.getByRole('tab', { name: 'Помощники', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Интерфейс', exact: true })).toHaveCount(0);
  await expect(page.getByTestId('volume-counters-settings')).toHaveCount(0);
});

test('режим редактора из Настроек действует в рабочей зоне сразу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // По умолчанию — WYSIWYG: разметка не видна, поле — contenteditable.
  await expect(page.getByTestId('chapter-rich-editor')).toBeVisible();

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-interface-tab-reading').click();
  const modeGroup = page.getByRole('group', { name: 'Режим показа текста' });
  await expect(modeGroup.getByRole('button', { name: 'Стили', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await modeGroup.getByRole('button', { name: 'Разметка', exact: true }).click();

  // Возвращаемся в рабочую зону: режим применился без перезагрузки.
  await page.getByRole('navigation').getByRole('button', { name: 'Текст', exact: true }).click();
  await expect(page.getByPlaceholder(/Начните писать текст главы/)).toBeVisible();
  await expect(page.getByTestId('chapter-rich-editor')).toHaveCount(0);
});

test('панель форматирования всегда наверху, настройки свёрнутости больше нет', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await expect(page.getByTestId('format-toolbar')).toBeVisible();
  await expect(page.getByTestId('editor-format-bold')).toBeVisible();
  await expect(page.getByTestId('format-rail-toggle')).toHaveCount(0);
  await expect(page.getByTestId('format-rail')).toHaveCount(0);

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-interface-tab-reading').click();
  await expect(page.getByRole('group', { name: 'Положение панели форматирования' })).toHaveCount(0);
  await expect(page.getByTestId('format-rail-collapsed')).toHaveCount(0);
});

test('«Сбросить настройки» спрашивает подтверждение и обещает сохранить рукописи', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-service').click();
  const reset = page.getByTestId('settings-reset');
  await expect(reset).toContainText('Сбросить настройки');
  await reset.click();

  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog).toContainText('Сбросить настройки приложения?');
  await expect(dialog).toContainText('ключи API будут удалены');
  await expect(dialog).toContainText('Книги, главы, Библия и история версий останутся на месте');
  await dialog.getByTestId('confirm-dialog-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(reset).toBeVisible();
});
