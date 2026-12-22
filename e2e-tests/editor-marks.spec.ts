import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

/**
 * Переключение строчных марок в WYSIWYG-редакторе.
 *
 * Два правила, без которых разметка книги портится:
 *  - нажатие на текст, который уже помечен, **снимает** марку, а не вкладывает
 *    вторую (`****` — не разметка);
 *  - марка через несколько абзацев ставится **по блокам**: в тег не попадают
 *    `div`-абзацы, поэтому деление на абзацы и пустая строка между ними целы.
 */

const BOOK: BookFixture = {
  id: 'marks-book',
  title: 'Марки главы',
  genre: 'Проза',
  synopsis: 'Книга для проверки переключения марок.',
  chapters: [
    { id: 'marks-ch-1', number: 1, title: 'Пролог', plan: '', content: '' },
  ],
};

function richEditor(page: Page) {
  return page.getByTestId('chapter-rich-editor');
}

/** Выделить содержимое первого тега марки: `strong`, `em` и т. п. */
async function selectMark(page: Page, selector: string): Promise<void> {
  await richEditor(page).evaluate((element: HTMLElement, sel: string) => {
    const mark = element.querySelector(sel);
    if (!mark) return;
    const range = document.createRange();
    range.selectNodeContents(mark);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, selector);
}

/** Выделить кусок первого текстового узла абзаца. */
async function selectInBlock(page: Page, blockIndex: number, from: number, to: number) {
  await richEditor(page).evaluate(
    (element: HTMLElement, params: [number, number, number]) => {
      const node = element.children[params[0]]?.firstChild;
      if (!node) return;
      const range = document.createRange();
      range.setStart(node, params[1]);
      range.setEnd(node, Math.min(params[2], node.textContent?.length ?? 0));
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    },
    [blockIndex, from, to]
  );
}

test('жирный по уже жирному тексту снимает марку, а не вкладывает вторую', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, {
    ...BOOK,
    chapters: [
      {
        id: 'marks-bold-1',
        number: 1,
        title: 'Пролог',
        plan: '',
        content: 'Он сказал **дверь** громко.',
      },
    ],
  });
  await gotoApp(page);

  const editor = richEditor(page);
  await expect(editor.locator('strong')).toHaveText('дверь');
  await expect(page.getByTestId('format-toolbar')).toBeVisible();
  await expect(page.getByTestId('editor-format-bold')).toBeVisible();

  // Выделение внутри марки: нажатие снимает её целиком.
  await selectMark(page, 'strong');
  await page.getByTestId('editor-format-bold').click();

  await expect(editor.locator('strong')).toHaveCount(0);
  await expect(editor).toContainText('Он сказал дверь громко.');

  // Повторное нажатие на том же слове ставит марку обратно.
  await selectInBlock(page, 0, 10, 15);
  await page.getByTestId('editor-format-bold').click();
  await expect(editor.locator('strong')).toHaveText('дверь');
});

test('марка через два абзаца помечает каждый абзац отдельно', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, {
    ...BOOK,
    chapters: [
      {
        id: 'marks-bold-2',
        number: 1,
        title: 'Пролог',
        plan: '',
        content: 'Первый абзац.\n\nВторой абзац.',
      },
    ],
  });
  await gotoApp(page);

  const editor = richEditor(page);
  const blocks = () => editor.evaluate(el => el.children.length);
  await expect.poll(blocks).toBe(3);

  await expect(page.getByTestId('format-toolbar')).toBeVisible();
  await expect(page.getByTestId('editor-format-bold')).toBeVisible();

  // Выделение от начала первого абзаца до конца второго — через пустую строку.
  await editor.evaluate((element: HTMLElement) => {
    const first = element.children[0]?.firstChild;
    const last = element.children[2]?.firstChild;
    if (!first || !last) return;
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(last, last.textContent?.length ?? 0);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await page.getByTestId('editor-format-bold').click();

  // Каждый абзац помечен своим тегом: блочные элементы внутрь марки не попали,
  // поэтому пустая строка и деление на абзацы остались на месте.
  await expect(editor.locator('strong')).toHaveCount(2);
  await expect(editor.locator('strong').first()).toHaveText('Первый абзац.');
  await expect(editor.locator('strong').last()).toHaveText('Второй абзац.');
  await expect.poll(blocks).toBe(3);
});
