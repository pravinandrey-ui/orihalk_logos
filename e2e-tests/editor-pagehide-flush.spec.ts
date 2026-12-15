import { expect, test } from './fixtures/app';
import { chapterRecordKey } from '../src/utils/storage/recordKeys';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, readRecordValue, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';
import { readIndexedDbValue } from './fixtures/storage';

/**
 * Закрытие вкладки не теряет последний ввод.
 *
 * Редактор пишет текст с debounce 600 мс. Если вкладку закрыть/свернуть раньше,
 * без явного флаша последние символы оставались только в локальном состоянии.
 * `installLifecycleHooks` на `pagehide`/`visibilitychange` сначала применяет
 * отложенный ввод (`flushPendingContent`), затем сбрасывает очередь хранилища.
 *
 * Тест шлёт `pagehide` вручную (страница жива, поэтому асинхронная запись в
 * IndexedDB успевает завершиться) и проверяет, что набранное дошло до записи
 * главы. Без флаша debounce ещё не сработал — и текста в хранилище нет.
 */

const BOOK: BookFixture = {
  id: 'pagehide-book',
  title: 'Закрытие вкладки',
  genre: 'Проза',
  synopsis: 'Проверка сохранения последнего ввода при закрытии вкладки.',
  chapters: [
    { id: 'pagehide-ch-1', number: 1, title: 'Пролог', content: 'Исходный текст.' },
  ],
};

test('pagehide сбрасывает отложенный ввод редактора в хранилище', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: true });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.press('End');
  // Набираем и сразу «закрываем вкладку» — до срабатывания debounce 600 мс.
  await page.keyboard.type(' ДОПИСАНО');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));

  // Синхронный черновик-щит обязан появиться в тот же миг: дебаунс 500 мс ещё
  // не истёк, а асинхронная запись в IndexedDB может не успеть до выгрузки.
  const draftKey = `${STORAGE_KEYS.editorDraftPrefix}${BOOK.id}:pagehide-ch-1`;
  await expect
    .poll(() => readIndexedDbValue(page, draftKey), { timeout: 300, intervals: [20] })
    .toContain('ДОПИСАНО');

  await expect
    .poll(
      async () => readRecordValue(page, 'chapters', chapterRecordKey(BOOK.id, 'pagehide-ch-1')),
      { timeout: 5000 }
    )
    .toContain('ДОПИСАНО');
});
