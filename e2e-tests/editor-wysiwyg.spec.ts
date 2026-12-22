import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedCounterFormats, seedEditorPrefs } from './fixtures/editor';

/**
 * WYSIWYG-редактор главы (по умолчанию): маркеры авторской разметки не видны,
 * стили рисуются настоящими тегами, а в книге после сохранения остаётся прежняя
 * разметка. Счётчик объёма маркеры не считает.
 *
 * Проверяем то, что видит автор: нет `*`/`**`/`__` в тексте, курсив настоящий,
 * панель форматирования закреплена слева и сворачивается.
 */

const BOOK: BookFixture = {
  id: 'wysiwyg-book',
  title: 'Стили главы',
  genre: 'Проза',
  synopsis: 'Книга для проверки WYSIWYG-редактора.',
  chapters: [
    {
      id: 'wysiwyg-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Он сказал *тихо*, что **дверь** открыта, и __ушёл__.',
    },
  ],
};

/** Текст редактора: в rich-режиме это contenteditable, а не textarea. */
function richEditor(page: Page) {
  return page.getByTestId('chapter-rich-editor');
}

test('маркеры скрыты, курсив настоящий, объём не считает разметку', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedCounterFormats(page, ['authorSheets', 'words']);
  await seedBook(page, BOOK);
  await gotoApp(page);

  const editor = richEditor(page);
  await expect(editor).toBeVisible();

  // В видимом тексте нет символов разметки.
  await expect(editor).toContainText('Он сказал тихо, что дверь открыта, и ушёл.');
  await expect(editor).not.toContainText('*');
  await expect(editor).not.toContainText('__');

  // Стили — настоящие теги, а не звёздочки.
  await expect(editor.locator('em')).toHaveText('тихо');
  await expect(editor.locator('strong')).toHaveText('дверь');
  await expect(editor.locator('u')).toHaveText('ушёл');

  // Маркеры не входят в объём: «Он сказал тихо, что дверь открыта, и ушёл» — 8 слов.
  await expect(page.getByTestId('counter-picker')).toContainText('8 слов');
});

test('пустые строки не размножаются при пересборке дерева', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedCounterFormats(page, ['authorSheets', 'words']);
  await seedBook(page, {
    ...BOOK,
    id: 'wysiwyg-paragraphs',
    chapters: [
      {
        id: 'wysiwyg-p-1',
        number: 1,
        title: 'Первая',
        plan: '',
        content: 'Первый абзац.\n\nВторой абзац.',
      },
      { id: 'wysiwyg-p-2', number: 2, title: 'Вторая', plan: '', content: 'Другая глава.' },
    ],
  });
  await gotoApp(page);

  const editor = richEditor(page);
  const tree = page.getByTestId('chapter-tree');
  // Блоки редактора — его прямые дети: строка = `<div>`, пустая строка = `<div><br></div>`.
  const blocks = () => editor.evaluate(el => el.children.length);

  // Абзацный разрыв — ровно один пустой блок между строками текста.
  await expect.poll(blocks).toBe(3);

  for (let round = 0; round < 2; round++) {
    await editor.locator('div').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('X');
    // Сохранение по debounce (600мс) — ждём статус, а не «спим».
    await expect(page.locator('[data-save-state="saving"]')).toBeVisible();
    await expect(page.locator('[data-save-state="saved"]')).toBeVisible();

    // Уходим на другую главу и возвращаемся: дерево пересобирается из книги.
    await tree.getByTitle('Вторая').click();
    await expect(page.getByTestId('chapter-indicator')).toContainText('Глава 2');
    await tree.getByTitle('Первая').click();
    await expect(page.getByTestId('chapter-indicator')).toContainText('Глава 1');

    await expect(editor).toBeVisible();
    await expect.poll(blocks).toBe(3);
    // Объём не растёт от пересборки: набранный символ не добавил слова.
    await expect(page.getByTestId('counter-picker')).toContainText('4 слова');
  }
});

test('верхняя панель всегда видна, марка ставится на выделение', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  const book: BookFixture = {
    ...BOOK,
    id: 'wysiwyg-book-rail',
    chapters: [{ id: 'wysiwyg-ch-rail', number: 1, title: 'Пролог', plan: '', content: '' }],
  };
  await seedBook(page, book);
  await gotoApp(page);

  // Верхняя панель видна сразу — без кнопки `#` и без раскрытия.
  await expect(page.getByTestId('format-toolbar')).toBeVisible();
  await expect(page.getByTestId('editor-format-italic')).toBeVisible();
  await expect(page.getByTestId('format-rail-toggle')).toHaveCount(0);

  const editor = richEditor(page);
  await editor.click();
  await page.keyboard.type('Тихий вечер');

  // Выделяем «вечер» двойным протягиванием и ставим курсив кнопкой рейла.
  await editor.evaluate((element: HTMLElement) => {
    const textNode = element.querySelector('div')?.firstChild;
    if (!textNode) return;
    const range = document.createRange();
    range.setStart(textNode, 6);
    range.setEnd(textNode, 11);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await page.getByTestId('editor-format-italic').click();

  // В тексте появился настоящий курсив, а не звёздочки.
  await expect(editor.locator('em')).toHaveText('вечер');
  await expect(editor).not.toContainText('*');
});
