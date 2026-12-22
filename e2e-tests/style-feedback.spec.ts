import { test, expect } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * Стиль из прочтения: метка «Плохо» и заметка из текста главы.
 *
 * Проверяем главный сценарий трёх слоёв: выделение в редакторе → контекстное
 * меню (правая кнопка) → метка «Плохо» с цитатой и подписью поля → карточка в
 * секции «Заметки для ИИ» → «В стиль книги» требует формулировки и
 * подтверждения (цитата правилом не становится) → правило записано в книгу и
 * пункт помечен «в стиле книги». Второй сценарий — заметка для ИИ сохраняет
 * цитату-якорь, но не попадает в обычные «Заметки».
 */
const CONTENT =
  'Тьма сгущалась над лесом, и фонарь погас. Виктор шагнул в темноту и услышал вой.';

async function seedStyleBook(page: Page): Promise<void> {
  await seedBook(page, {
    id: 'e2e-style-book',
    title: 'Книга меток',
    genre: 'Мистический детектив',
    synopsis: 'Тестовая книга для проверки меток стиля.',
    chapters: [
      {
        id: 'style-ch-1',
        number: 1,
        title: 'Глава 1: Ночь',
        plan: 'План главы.',
        content: CONTENT,
      },
    ],
  });
}

/**
 * Выделяет начало главы и открывает контекстное меню (правая кнопка мыши):
 * автоматической панели при выделении больше нет — все действия с фрагментом
 * живут в одном меню.
 */
async function openSelectionMenu(page: Page): Promise<void> {
  const richEditor = page.getByTestId('chapter-rich-editor');
  const markupEditor = page.locator('[data-testid="chapter-text-frame"] textarea');
  await expect(richEditor.or(markupEditor)).toBeVisible();

  const selected = await page.evaluate(() => {
    const frame = document.querySelector('[data-testid="chapter-text-frame"]');
    const root = document.querySelector('[data-testid="chapter-rich-editor"]') as HTMLElement | null;
    if (frame && root) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode() as Text | null;
      if (!node) return false;
      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, Math.min(36, node.data.length));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      root.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 260,
          clientY: 220,
        })
      );
      return true;
    }
    const area = frame?.querySelector('textarea');
    if (frame && area) {
      area.focus();
      area.setSelectionRange(0, 36);
      area.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 260,
          clientY: 220,
        })
      );
      return true;
    }
    return false;
  });
  expect(selected).toBe(true);
}

test('метка «Плохо» становится правилом книги только после подтверждения', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedStyleBook(page);
  await gotoApp(page);
  await openSelectionMenu(page);
  const menu = page.getByTestId('editor-context-menu');
  await expect(menu).toBeVisible();
  await menu.getByTestId('editor-context-ai').getByRole('menuitem', { name: 'Плохо' }).click();

  // Цитата видна в редакторе метки, а не только в подсказке при наведении.
  await expect(menu.getByTestId('style-mark-editor')).toBeVisible();
  await expect(menu.getByTestId('style-mark-quote')).toContainText('Тьма сгущалась');

  // Подпись поля следует за вердиктом: «что именно сработало» при «Плохо»
  // просило похвалить плохой фрагмент.
  const whyField = page.getByPlaceholder('Что не так и как исправить');
  await whyField.fill('Штамп финала');
  await whyField.press('Enter');

  // Пример попал в главу: карточка в разделе «Заметки для ИИ».
  await openContextSection(page, /Заметки для ИИ/);
  const section = page.getByTestId('context-style-section');
  await expect(section).toBeVisible();
  await expect(section).toContainText('Штамп финала');
  await expect(section).toContainText('Заметки для ИИ к этому тексту: 1');

  // «В стиль книги» не переносит цитату: открывается диалог с формулировкой.
  await section.getByRole('button', { name: 'В стиль книги' }).click();
  const dialog = page.getByTestId('style-rules-dialog');
  await expect(dialog).toBeVisible();
  // Формулировка предложена детерминированно (ключа API в тесте нет) и отмечена.
  await expect(dialog.getByRole('textbox').first()).toHaveValue('Штамп финала');

  await dialog.getByRole('button', { name: /Добавить в стиль книги/ }).click();
  await expect(dialog).toBeHidden();

  // Провенанс переноса: пункт помечен «в стиле книги».
  await expect(section.getByText('в стиле книги')).toBeVisible();
});

/**
 * Поле «Своё замечание к стилю…»: `Esc` отменяет ввод.
 *
 * Обработчика не было вовсе, поэтому `Esc` в поле уходил вверх — в zen-режиме
 * выходил из фокусировки, а черновик оставался. Теперь `Esc` чистит черновик и
 * снимает фокус, ничего не записывая в книгу; событие не всплывает.
 */
test('Esc в поле заметки очищает черновик и не пишет в книгу', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedStyleBook(page);
  await gotoApp(page);
  await openContextSection(page, /Заметки для ИИ/);

  const input = page.getByTestId('context-style-note-input');
  await input.click();
  await input.fill('Черновик, который не нужен');
  await input.press('Escape');

  await expect(input).toHaveValue('');
  await expect(input).not.toBeFocused();
  // В книгу ничего не ушло: замечаний по-прежнему нет.
  await expect(page.getByTestId('context-style-empty')).toBeVisible();
});

test('заметка, снятая с выделения, сохраняет цитату', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedStyleBook(page);
  await gotoApp(page);
  await openSelectionMenu(page);
  const menu = page.getByTestId('editor-context-menu');
  await menu.getByTestId('editor-context-ai').getByRole('menuitem', { name: 'Заметка', exact: true }).click();

  // У заметки для ИИ своя подпись: это не «почему так?», а что поправить во фрагменте.
  const noteField = page.getByPlaceholder('Что поправить во фрагменте');
  await noteField.fill('Больше действия в диалогах');
  await noteField.press('Enter');

  // Заметка для ИИ не попадает в обычную панель «Заметки» — это отдельный слой.
  await expect(page.getByTestId('footnotes-panel')).toHaveCount(0);

  await openContextSection(page, /Заметки для ИИ/);
  const section = page.getByTestId('context-style-section');
  await expect(section).toBeVisible();
  // Цитата-якорь на карточке: по ней замечание находит себя в новом тексте.
  await expect(section).toContainText('Тьма сгущалась');
  await expect(section).toContainText('Больше действия в диалогах');
});
