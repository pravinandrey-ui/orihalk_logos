import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, readRecordValue, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';
import { chapterRecordKey } from '../src/utils/storage/recordKeys';

/**
 * Литературный отступ абзаца в редакторе главы (режим WYSIWYG).
 *
 * Первая строка повествовательного абзаца получает `text-indent: 1.5em`, как в
 * книжной вёрстке и в экспорте, а реплики диалога (`—`) и цитаты `blockquote` —
 * нет. Отступ живёт только в слое показа: в книге остаётся та же авторская
 * разметка, поэтому в сохранённом тексте нет ни `data-dialogue`, ни стилей.
 */

const BOOK: BookFixture = {
  id: 'editor-indent-book',
  title: 'Отступы',
  genre: 'Проза',
  synopsis: 'Книга для проверки литературного отступа абзаца.',
  chapters: [
    {
      id: 'indent-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: 'Первый абзац.\n\n— Реплика вслух.\n\n> Цитата из письма.\n\nВторой абзац.',
    },
  ],
};

/** Блоки редактора с их отступом и кеглем: `1.5em` считаем от кегля блока. */
async function readBlocks(page: Page) {
  return page.getByTestId('chapter-rich-editor').evaluate((root: HTMLElement) =>
    Array.from(root.children).map(child => {
      const style = window.getComputedStyle(child as HTMLElement);
      return {
        tag: child.tagName,
        text: (child.textContent ?? '').trim(),
        indent: Number.parseFloat(style.textIndent) || 0,
        fontSize: Number.parseFloat(style.fontSize) || 16,
      };
    })
  );
}

test('абзацы получают литературный отступ, реплика и цитата — нет', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();
  await expect(editor).toContainText('Первый абзац.');

  const blocks = await readBlocks(page);
  const first = blocks.find(block => block.text === 'Первый абзац.');
  const second = blocks.find(block => block.text === 'Второй абзац.');
  const dialogue = blocks.find(block => block.text === '— Реплика вслух.');
  const quote = blocks.find(block => block.tag === 'BLOCKQUOTE');

  if (!first || !second || !dialogue || !quote) throw new Error('Блоки абзацев не найдены');

  // Повествование: отступ ровно 1.5em от собственного кегля блока.
  expect(first.indent).toBeCloseTo(first.fontSize * 1.5, 1);
  expect(second.indent).toBeCloseTo(second.fontSize * 1.5, 1);
  // Реплика и цитата — по книжной норме без отступа.
  expect(dialogue.indent).toBe(0);
  expect(quote.indent).toBe(0);

  // Отступ — только показ: в книге та же разметка, без служебных атрибутов.
  await editor.locator('div').last().click();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();

  // Текст главы живёт отдельной записью (`chapters`), а не в документе книги.
  // Запись идёт через отложенный flush: ждём фактическое содержимое, а не только
  // индикатор «Сохранено» — иначе тест ловит гонку автописца.
  await expect
    .poll(
      async () =>
        await readRecordValue(page, 'chapters', chapterRecordKey(BOOK.id, 'indent-ch-1')),
      { timeout: 5_000 }
    )
    .toContain('Второй абзац.!');
  const stored = await readRecordValue(page, 'chapters', chapterRecordKey(BOOK.id, 'indent-ch-1'));
  expect(stored).toContain('Второй абзац.!');
  expect(stored).not.toContain('data-dialogue');
  expect(stored).not.toContain('text-indent');
  // Реплика осталась авторской строкой с тире, а не превратилась в разметку.
  expect(stored).toContain('— Реплика вслух.');
});
