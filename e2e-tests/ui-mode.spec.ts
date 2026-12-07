import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Режим интерфейса «Простой / Экспертный».
 *
 * Обещание режима — не «спрятать кнопки», а убрать когнитивную нагрузку: по
 * умолчанию автор видит письмо, Библию и книги, а мастерская промптов, свои
 * агенты, статистика и температура появляются только в экспертном режиме.
 *
 * Проверяем три вещи, которые легко сломать: простой режим действительно
 * стартовый и скрывает «Аналитику»/«Детали», переключатель в меню профиля
 * возвращает их (обратная дорога цела), а «Сервис» в настройках честно теряет
 * статистику расходов.
 *
 * В строке рабочей зоны переключателя больше нет: строка занята запуском этапа,
 * а режим — привычка устройства.
 */

const BOOK: BookFixture = {
  id: 'ui-mode-book',
  title: 'Тихий режим',
  genre: 'Проза',
  synopsis: 'Книга для проверки режима интерфейса.',
  chapters: [{ id: 'ui-mode-ch-1', number: 1, title: 'Пролог', content: 'Первый абзац.' }],
};

const DESKTOP = { width: 1440, height: 900 };

test('простой режим по умолчанию скрывает «Аналитику» и «Детали»', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Режим читается и по атрибуту (на нём держатся стили и e2e), и по шапке.
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'simple');

  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('button', { name: 'Написание', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Библия мира', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Книги', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Настройки', exact: true })).toBeVisible();

  // Тонкости спрятаны: мастерская промптов и аналитика живут за этими вкладками.
  await expect(nav.getByRole('button', { name: 'Аналитика', exact: true })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Детали', exact: true })).toHaveCount(0);
});

test('«Оформление» в меню профиля включает экспертные разделы', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  // В строке рабочей зоны переключателя нет — режим живёт в меню профиля.
  await expect(page.getByTestId('workspace-ui-mode')).toHaveCount(0);

  // Один раздел «Оформление»: тема, режим и раскладка тумблерами, без пунктов
  // меню с галочками (пункт закрывал бы список на выборе).
  await page.getByTestId('header-profile-menu').click();
  const appearance = page.getByTestId('header-appearance');
  await expect(appearance).toBeVisible();
  await expect(page.getByTestId('header-layout-segments')).toBeVisible();

  await page
    .getByTestId('header-ui-mode')
    .getByRole('switch', { name: 'Экспертный режим' })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'expert');

  // Тумблер не пункт меню: список остаётся открытым, режим читается на месте.
  await expect(
    page.getByTestId('header-ui-mode').getByRole('switch', { name: 'Экспертный режим' })
  ).toBeChecked();

  // Открытое меню скрывает остальную страницу от вспомогательных технологий
  // (Radix ставит `aria-hidden` соседям), поэтому разделы проверяем после закрытия.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('header-appearance')).toHaveCount(0);

  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('button', { name: 'Аналитика', exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Детали', exact: true })).toBeVisible();

  // Обратная дорога: режим возвращается там же, где включался.
  await page.getByTestId('header-profile-menu').click();
  await page
    .getByTestId('header-ui-mode')
    .getByRole('switch', { name: 'Экспертный режим' })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'simple');
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('button', { name: 'Детали', exact: true })).toHaveCount(0);
});

/**
 * «Метрики» — тонкость, как и «Статистика токенов»: в простом режиме блока в
 * меню профиля нет вовсе. Раньше он рендерился всегда, хотя комментарий рядом
 * обещал обратное, и простой режим показывал токены и стоимость.
 *
 * Меню профиля общее для телефона и десктопа, поэтому проверки одной раскладки
 * достаточно: это одна и та же разметка.
 */
test('в простом режиме в меню профиля нет блока «Метрики»', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('header-profile-menu').click();
  await expect(page.getByTestId('header-appearance')).toBeVisible();
  await expect(page.getByTestId('header-metrics')).toHaveCount(0);

  // В экспертном режиме блок возвращается на место — это не удаление, а режим.
  await page
    .getByTestId('header-ui-mode')
    .getByRole('switch', { name: 'Экспертный режим' })
    .click();
  await expect(page.getByTestId('header-metrics')).toBeVisible();
});

/**
 * Подпись тумблера показывает **текущий** режим: «выключено» у тумблера
 * «Экспертный режим» читалось как неизвестность. Доступное имя тумблера при
 * этом не меняется — это имя, а не значение, иначе скринридер получал бы новое
 * имя после каждого переключения.
 */
test('подпись тумблера режима показывает текущий режим', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('header-profile-menu').click();
  const row = page.getByTestId('header-ui-mode');
  await expect(row).toContainText('Простой режим');

  await row.getByRole('switch', { name: 'Экспертный режим' }).click();
  await expect(row).toContainText('Экспертный режим');
  await expect(row).not.toContainText('Простой режим');
});

test('«Подключение» в настройках теряет статистику токенов до экспертного режима', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByTestId('settings-nav-service').click();

  // Ключи остаются — это не тонкость.
  await expect(page.getByTestId('settings-open-api')).toBeVisible();
  await expect(page.getByTestId('settings-open-stats')).toHaveCount(0);

  // «Импорт и экспорт» — тоже не тонкость, но живёт теперь в «Сохранении и копиях».
  await page.getByTestId('settings-nav-storage').click();
  await expect(page.getByTestId('settings-open-transfer')).toBeVisible();

  // Тот же режим переключается из «Настроек → Интерфейс»: статистика появляется.
  await page.getByTestId('settings-nav-interface').click();
  await page
    .getByTestId('appearance-ui-mode')
    .getByRole('button', { name: 'Экспертный', exact: true })
    .click();
  await expect(page.locator('html')).toHaveAttribute('data-mode', 'expert');

  // Кнопка статистики живёт в «Подключении» — туда и возвращаемся: режим
  // решает, существует ли она, а раздел остаётся тем же, что и в простом режиме.
  await page.getByTestId('settings-nav-service').click();
  await expect(page.getByTestId('settings-open-stats')).toBeVisible();
});
