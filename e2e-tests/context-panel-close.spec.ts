import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Общая левая панель: одно действие сворачивания раздела — повторное нажатие
 * на его пиктограмму; закрытие листа — своя кнопка «Закрыть».
 *
 * После объединения панелей «Главы» — такой же раздел, как «План»: повторное
 * нажатие на активный контекстный значок возвращает к главам, а рейл остаётся.
 */

const BOOK: BookFixture = {
  id: 'context-close-book',
  title: 'Один крестик',
  genre: 'Проза',
  synopsis: 'Книга для проверки кнопок закрытия левой панели.',
  chapters: [
    {
      id: 'context-close-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Тихий вечер. Маяк включился сам.',
    },
  ],
};

const TABLET = { width: 1024, height: 900 };
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

test('на планшете 1024×900 панель открывается листом с одним крестиком', async ({ page }) => {
  await page.setViewportSize(TABLET);
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Колонки на такой ширине нет — открываем панель из шапки.
  await expect(page.getByTestId('workspace-sidebar')).toHaveCount(0);
  await page.getByTestId('header-chapters').click();

  const sheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(sheet.getByTestId('context-rail')).toBeVisible();
  await expect(sheet.getByTestId('context-panel-close')).toHaveCount(1);
  await expect(sheet.getByTestId('context-section-collapse')).toHaveCount(0);

  await sheet.getByTestId('context-panel-close').click();
  await expect(sheet).toHaveCount(0);
});

test('на телефоне 390×844 лист открывается вкладкой «Мир» и закрывается крестиком', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('mobile-tab-world').click();
  const sheet = page.getByRole('dialog', { name: 'Структура и контекст главы' });
  await expect(sheet.getByTestId('context-rail')).toBeVisible();
  await expect(sheet.getByTestId('context-panel-close')).toHaveCount(1);

  await sheet.getByTestId('context-panel-close').click();
  await expect(sheet).toHaveCount(0);
});

test('на 1440×900 раздел закрывается повторным нажатием значка, рейл остаётся', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  // По умолчанию открыты главы: рейл и колонка на месте.
  await expect(page.getByTestId('chapter-tree-column')).toBeVisible();
  await expect(page.getByTestId('context-rail')).toBeVisible();
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(page.getByTestId('header-context')).toHaveCount(0);

  const planIcon = page.getByTestId('context-rail-plan');
  await planIcon.click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();
  await expect(planIcon).toHaveAttribute('aria-pressed', 'true');

  // Крестика нет ни в шапке раздела, ни в рейле: раздел закрывается тем же
  // значком, а в шапке раздела нет кнопок.
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(
    page.getByTestId('context-section-header').getByRole('button')
  ).toHaveCount(0);

  await planIcon.click();
  await expect(page.getByTestId('context-section-column')).toHaveCount(0);
  await expect(planIcon).toHaveAttribute('aria-pressed', 'false');
  // Активный значок сворачивает общую панель до рейла; рейл остаётся на месте.
  await expect(page.getByTestId('chapter-tree-column')).toHaveCount(0);
  await expect(page.getByTestId('context-rail')).toBeVisible();
  await expect(page.getByTestId('workspace-sidebar-expand')).toBeVisible();
  await expect(page.getByTestId('header-context')).toHaveCount(0);

  // Клик по значку в свёрнутом рейле разворачивает панель на этом разделе.
  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();
  await expect(planIcon).toHaveAttribute('aria-pressed', 'true');
});

test('кнопки «спрятать панель целиком» больше нет ни на одной ширине', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();

  await expect(page.getByTestId('context-panel-collapse')).toHaveCount(0);
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(page.getByTestId('header-context')).toHaveCount(0);
  await expect(page.getByTestId('context-rail')).toBeVisible();
});
