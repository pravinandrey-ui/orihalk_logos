import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Повторный UX-проход: сноски как в Word (панель справа/внизу), печать/PDF
 * со сносками или без, свёрнутый предпросмотр экспорта и редактируемая доска
 * «Сюжет → Сцены» с ручными связями сцен.
 */

const BOOK: BookFixture = {
  id: 'feedback-ux-book',
  title: 'Тихий порт',
  genre: 'Проза',
  synopsis: 'Книга для проверки сносок, экспорта и движения мира.',
  entities: {
    characters: [
      { id: 'ux-c1', name: 'Виктор', description: 'Герой', status: 'active' },
      { id: 'ux-c2', name: 'Марта', description: 'Смотритель', status: 'active' },
    ],
    locations: [
      { id: 'ux-l1', name: 'Порт', description: 'Гавань', status: 'active' },
      { id: 'ux-l2', name: 'Маяк', description: 'Башня', status: 'active' },
    ],
    items: [],
    plotLines: [
      {
        id: 'ux-p1',
        name: 'Тайна маяка',
        description: 'Свет не должен гаснуть',
        status: 'in_progress',
        involvedCharacters: ['ux-c1'],
        involvedLocations: ['ux-l2'],
      },
    ],
  },
  chapters: [
    {
      id: 'ux-ch-1',
      number: 1,
      title: 'Прибытие',
      plan: '',
      scenePlan: { place: 'Порт' },
      content: 'Виктор сошёл на берег в Порту[^1].\n\n* * *\n\nНа маяке никого не было.\n\n[^1]: старый маяк',
    },
  ],
};

async function openWorldMovement(page: Page): Promise<void> {
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-bible').click();
  await page.getByRole('tab', { name: 'Сюжет', exact: true }).click();
  await expect(page.getByTestId('world-movement-tab')).toBeVisible();
  await expect(page.getByTestId('story-view-scenes')).toHaveAttribute('aria-selected', 'true');
}

test('сноски: надстрочный номер, панель справа с правкой, настройка «внизу»', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // В визуальном редакторе — надстрочный номер, а не сырая метка `[^1]`.
  const editor = page.getByTestId('chapter-rich-editor');
  const ref = editor.locator('sup.footnote-ref');
  await expect(ref).toHaveText('1');
  await expect(ref).toHaveAttribute('title', 'старый маяк');

  // Панель по умолчанию справа от текста; текст сноски правится в ней.
  const panel = page.getByTestId('footnotes-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-placement', 'right');
  const note = page.getByTestId('footnote-note-1');
  await expect(note).toHaveValue('старый маяк');
  await note.fill('новый маяк');
  await expect(ref).toHaveAttribute('title', 'новый маяк');
  // Горизонтальной прокрутки от третьей колонки нет.
  const doc = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    vw: window.innerWidth,
  }));
  expect(doc.sw).toBeLessThanOrEqual(doc.vw + 1);

  // Настройка переносит панель вниз под текст.
  await page.getByTestId('app-tab-settings').click();
  // Правка сноски изменила текст главы: уход из зоны спрашивает про Библию.
  await page.getByRole('button', { name: 'Перейти без обновления' }).click();
  await expect(page.getByTestId('settings-nav')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('settings-interface-tab-reading').click();
  await expect(page.getByTestId('editor-footnote-placement')).toBeVisible();
  await page.getByTestId('editor-footnote-placement').getByRole('button', { name: 'Внизу' }).click();
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-workspace').click();
  await expect(page.getByTestId('footnotes-panel')).toHaveAttribute('data-placement', 'bottom');
});

test('экспорт: предпросмотр скрыт, печать отдельно с выбором сносок, варианты в «Для опытных»', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Меню профиля → «Загрузить или сохранить…» открывает мастер экспорта.
  await page.getByTestId('header-profile-menu').click();
  await page.getByRole('menuitem', { name: 'Загрузить или сохранить…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Загрузить или сохранить' });
  await expect(dialog).toBeVisible();

  // Предпросмотр свёрнут по умолчанию и раскрывается кнопкой.
  await expect(dialog.getByTestId('export-preview-body')).toHaveCount(0);
  await expect(dialog.getByTestId('export-preview-toggle')).toHaveText('Показать');
  await dialog.getByTestId('export-preview-toggle').click();
  await expect(dialog.getByTestId('export-preview-body')).toBeVisible();
  await expect(dialog.getByTestId('export-preview-body')).toContainText('Виктор сошёл');

  // Печать/PDF — отдельный блок, с выбором «Со сносками / Без сносок».
  const printBlock = dialog.getByTestId('export-print-block');
  await expect(printBlock).toBeVisible();
  await expect(printBlock.getByTestId('export-print-pdf')).toBeVisible();
  await expect(printBlock).toContainText('Со сносками');
  await expect(printBlock).toContainText('Без сносок');
  // Вариантные главы уехали из основного мастера экспорта.
  await expect(dialog.getByTestId('export-include-variants')).toHaveCount(0);
  // Форматы — одинаковые карточки-переключатели.
  await expect(dialog.getByTestId('export-format-markdown')).toHaveAttribute('role', 'radio');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Экспертный параметр — в «Настройки → Для опытных».
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-nav-advanced').click();
  await expect(page.getByTestId('settings-export-variants')).toBeVisible();

  // Повторное открытие мастера снова показывает предпросмотр свёрнутым.
  await page.getByTestId('app-tab-projects').click();
  await page.getByTestId('header-profile-menu').click();
  await page.getByRole('menuitem', { name: 'Загрузить или сохранить…' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('export-preview-body')).toHaveCount(0);
});

test('движение мира: карточки сцен редактируются, добавляются вручную и сбрасываются к тексту', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWorldMovement(page);

  // Навигация «Мира» — вертикальный список разделов слева, как в настройках.
  await expect(page.getByTestId('bible-nav')).toBeVisible();
  await expect(page.getByTestId('movement-scene-1-0')).toContainText('Место: Порт');
  await expect(page.getByTestId('movement-scene-1-0')).toContainText('Виктор');
  await expect(page.getByTestId('movement-scene-1-0')).toContainText('Тайна маяка');

  // Добавляем локацию вручную во вторую сцену через подвкладки (клавиатурный путь).
  const scene2 = page.getByTestId('movement-scene-1-1');
  await expect(scene2).not.toContainText('Порт');
  await page.getByTestId('movement-add-kind-location').click();
  await page.getByTestId('movement-add-element-ux-l1').click();
  await page.getByTestId('movement-add-scene-ux-ch-1-1').click();
  await page.getByTestId('movement-add-submit').click();
  await expect(scene2.getByTestId('movement-chip-location-ux-l1')).toBeVisible();
  await expect(scene2).toContainText('Порт');
  // Ручная связь заменяет автоподсказки и предлагает сброс к тексту.
  await expect(page.getByTestId('movement-reset-1-1')).toBeVisible();

  // Сброс возвращает автоподсказки сцены.
  await page.getByTestId('movement-reset-1-1').click();
  await expect(scene2.getByTestId('movement-chip-location-ux-l1')).toHaveCount(0);
  await expect(scene2).not.toContainText('Порт');

  // Сцены переставляются кнопками и перетаскиванием (здесь — кнопкой вправо).
  await page.getByRole('button', { name: 'Сцену 1 правее' }).click();
  await expect(page.getByTestId('movement-scene-1-0')).toContainText('На маяке');
});
