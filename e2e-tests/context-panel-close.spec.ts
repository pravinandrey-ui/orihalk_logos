import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Правая область: **одно** действие сворачивания раздела — повторное нажатие на
 * его пиктограмму.
 *
 * История: сначала «Свернуть» прятал область целиком и рядом жил `✕` шапки
 * раздела; потом крестик переехал в клетку шапки полосы
 * (`context-section-collapse`). Теперь нет и его: строка действий идёт над всеми
 * колонками во всю ширину окна, верхняя клетка полосы убрана, а раздел
 * сворачивается нажатием на уже активный значок. Подпись значка говорит об этом
 * словами: у активного — «Свернуть раздел».
 *
 * Лист на узком экране — не раздел, а панель: у него своя кнопка «Закрыть»
 * (`context-panel-close`), и она остаётся.
 */

const BOOK: BookFixture = {
  id: 'context-close-book',
  title: 'Один крестик',
  genre: 'Проза',
  synopsis: 'Книга для проверки кнопок закрытия правой панели.',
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

test('на планшете 1024×900 в выдвижной панели один крестик — у листа', async ({ page }) => {
  await page.setViewportSize(TABLET);
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Колонки контекста на такой ширине нет — открываем панель из шапки.
  await expect(page.getByTestId('context-column')).toHaveCount(0);
  await page.getByTestId('header-context').click();

  const sheet = page.getByRole('dialog', { name: 'Контекст главы' });
  await expect(sheet.getByTestId('context-rail')).toBeVisible();
  await expect(sheet.getByTestId('context-panel-close')).toHaveCount(1);
  // Кнопки сворачивания раздела нет нигде — ни в листе, ни в колонке.
  await expect(sheet.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);

  await sheet.getByTestId('context-panel-close').click();
  await expect(sheet).toHaveCount(0);
});

test('на телефоне 390×844 в нижнем листе контекста один крестик', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('mobile-tab-world').click();
  const sheet = page.getByRole('dialog', { name: 'Контекст главы' });
  await expect(sheet.getByTestId('context-rail')).toBeVisible();
  await expect(sheet.getByTestId('context-panel-close')).toHaveCount(1);

  await sheet.getByTestId('context-panel-close').click();
  await expect(sheet).toHaveCount(0);
});

test('на 1440×900 раздел сворачивается повторным нажатием значка, полоса остаётся', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Раздел не открыт: полоса на экране, сворачивать нечего, входа из шапки нет.
  await expect(page.getByTestId('context-column')).toBeVisible();
  await expect(page.getByTestId('context-rail')).toBeVisible();
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(page.getByTestId('header-context')).toHaveCount(0);

  const planIcon = page.getByTestId('context-rail-plan');
  await planIcon.click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();
  await expect(planIcon).toHaveAttribute('aria-pressed', 'true');
  // Намерение сказано словами: у активного значка — «Свернуть раздел».
  await expect(planIcon).toHaveAttribute('aria-label', /Свернуть раздел/);

  // Крестика нет ни в шапке раздела, ни в полосе: в шапке раздела вообще нет
  // кнопок — только название и подпись.
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(
    page.getByTestId('context-section-header').getByRole('button')
  ).toHaveCount(0);

  await planIcon.click();
  await expect(page.getByTestId('context-section-column')).toHaveCount(0);
  await expect(planIcon).toHaveAttribute('aria-pressed', 'false');
  await expect(planIcon).toHaveAttribute('aria-label', /Открыть раздел/);
  // Полоса значков осталась: это навигация по контексту главы, а не содержимое.
  await expect(page.getByTestId('context-column')).toBeVisible();
  await expect(page.getByTestId('context-rail')).toBeVisible();
  await expect(page.getByTestId('header-context')).toHaveCount(0);
});

test('кнопки «спрятать правую область целиком» больше нет ни на одной ширине', async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByTestId('context-rail-plan').click();
  await expect(page.getByTestId('context-section-column')).toBeVisible();

  // Действие одно: свернуть раздел пиктограммой. Прежняя кнопка «Свернуть»
  // исчезла вместе с состоянием `contextHidden` — спрятать полосу нечем, и это
  // правило, а не забытая кнопка.
  await expect(page.getByTestId('context-panel-collapse')).toHaveCount(0);
  await expect(page.getByTestId('context-section-collapse')).toHaveCount(0);
  await expect(page.getByTestId('header-context')).toHaveCount(0);
  await expect(page.getByTestId('context-rail')).toBeVisible();
});
