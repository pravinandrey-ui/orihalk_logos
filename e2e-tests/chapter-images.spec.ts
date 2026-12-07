import { expect, test } from './fixtures/app';
import { gotoApp, readRecordValue, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';
import { chapterRecordKey } from '../src/utils/storage/recordKeys';

/**
 * Иллюстрации главы: файл → вложение в `assets` → маркер в тексте → `figure` в
 * WYSIWYG.
 *
 * Проверяем главное свойство решения: картинка живёт **в тексте** строкой
 * `![[img:<id>|Подпись]]`, а байты — отдельной записью. Поэтому после вставки
 * маркер обязан оказаться в записи главы на диске (переживёт перезагрузку), а
 * в WYSIWYG на его месте — настоящий `figure`.
 */

const BOOK: BookFixture = {
  id: 'images-book',
  title: 'Книга с картинками',
  genre: 'Проза',
  synopsis: 'Иллюстрации в тексте главы.',
  chapters: [{ id: 'images-ch-1', number: 1, title: 'Порт', plan: '', content: '' }],
};

/** Крошечная картинка из SVG: canvas уменьшит её и пересохранит в JPEG. */
const SAMPLE = {
  name: 'порт.svg',
  mimeType: 'image/svg+xml',
  buffer: Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"><rect width="120" height="180" fill="#7c3aed"/></svg>'
  ),
};

test('иллюстрация из файла становится маркером в тексте и картинкой в WYSIWYG', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Рейл развёрнут: кнопка «Иллюстрация» живёт рядом с марками, а не в меню.
  await seedEditorPrefs(page, { mode: 'rich', railCollapsed: false });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Кнопка вставки живёт на панели форматирования — рядом с марками.
  await expect(page.getByTestId('editor-insert-image')).toBeVisible();

  // Файл выбирается тем же полем, что открывает кнопка (оно скрыто, но input
  // обязан существовать: иначе кнопка «Иллюстрация» ничего не откроет).
  await page.getByTestId('illustration-file-input').setInputFiles(SAMPLE);

  const figure = page.getByTestId('chapter-rich-editor').locator('figure[data-asset-id]');
  await expect(figure).toBeVisible();
  // Подпись по умолчанию — имя файла без расширения: её видит читатель.
  await expect(figure.locator('figcaption')).toHaveText('порт');

  // Маркер с id вложения записан в главу на диске: картинка переживёт перезагрузку,
  // потому что в тексте лежит не байт-массив, а адрес вложения.
  await expect
    .poll(() => readRecordValue(page, 'chapters', chapterRecordKey(BOOK.id, 'images-ch-1')), {
      timeout: 10_000,
    })
    .toContain('![[img:');
});

/**
 * Управление иллюстрациями (подпись, «К тексту», удаление, очистка сирот) больше
 * не живёт отдельным разделом правой области: подпись и «К тексту» нужны раз в
 * несколько глав, а значок занимал место рядом с «Планом» и «Правками». Вход —
 * пункт «Иллюстрации главы…» меню «…» строки рабочей зоны.
 */
test('«Иллюстрации главы» открываются из меню «…» и показывают маркеры главы', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, {
    ...BOOK,
    id: 'images-dialog-book',
    chapters: [
      {
        id: 'images-dialog-ch-1',
        number: 1,
        title: 'Порт',
        plan: '',
        content:
          'Начало главы.\n![[img:img-demo|Порт на рассвете]]\nСередина.\n![[img:img-demo-2|Порт в тумане]]\nКонец главы.',
      },
    ],
  });
  await gotoApp(page);

  await page.getByTestId('action-bar-menu').click();
  await page.getByTestId('action-bar-illustrations').click();

  const dialog = page.getByTestId('chapter-illustrations-dialog');
  await expect(dialog).toBeVisible();
  // Список собран по маркерам текста: обе иллюстрации главы на месте.
  await expect(dialog.getByTestId('chapter-illustrations')).toContainText('Порт на рассвете');
  await expect(dialog.getByTestId('chapter-illustrations')).toContainText('Порт в тумане');
  await expect(dialog.getByTestId('illustration-focus').first()).toBeVisible();
});

test('маркер иллюстрации виден в режиме разметки как служебная строка', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup' });
  await seedBook(page, {
    ...BOOK,
    id: 'images-markup-book',
    chapters: [
      {
        id: 'images-markup-ch-1',
        number: 1,
        title: 'Порт',
        plan: '',
        content: 'Начало главы.\n![[img:img-demo|Порт на рассвете]]\nКонец главы.',
      },
    ],
  });
  await gotoApp(page);

  // Маркер остаётся в тексте как есть — это честно: в режиме «разметка видна»
  // служебная строка и должна быть видна.
  const textarea = page.getByPlaceholder(/Начните писать текст главы/);
  await expect(textarea).toHaveValue(/!\[\[img:img-demo\|Порт на рассвете\]\]/);
});
