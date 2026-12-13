import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { seedEditorPrefs } from './fixtures/editor';

/**
 * Эпиграф главы.
 *
 * Поле живёт над текстом (`Chapter.epigraph`), а не разметкой в теле: правка
 * первого абзаца эпиграф не задевает.
 *
 * Что изменилось и почему спека переписана:
 *  - кнопки «Добавить эпиграф» под заголовком больше нет: пока эпиграфа нет, в
 *    рабочей области о нём ничего не напоминает;
 *  - добавить и изменить эпиграф можно инструментом цитаты в рейле редактора
 *    (`editor-epigraph`) — он открывает диалог «текст + источник»;
 *  - готовый эпиграф рендерится **внутри** полотна текста и уезжает вверх вместе
 *    с абзацами, а не занимает фиксированную зону над рамкой;
 *  - правка — маленьким «изменить» при наведении на сам эпиграф.
 *
 * Плюс HTML-выгрузка: там эпиграф обязан быть `blockquote.epigraph` с `footer`,
 * а не строкой в абзаце.
 */

const BOOK: BookFixture = {
  id: 'chapter-epigraph-book',
  title: 'Чёрный маяк',
  genre: 'Мистический детектив',
  synopsis: 'Смотритель маяка исчезает в ночь шторма.',
  chapters: [
    {
      id: 'epigraph-ch-1',
      number: 1,
      title: 'Маяк',
      plan: 'Смотритель выходит на свет.',
      content: 'Первый абзац главы.\n\nВторой абзац главы.',
    },
  ],
};

const EPIGRAPH_TEXT = 'Маяк светит даже в туман.';
const EPIGRAPH_SOURCE = 'Старая карта';

/** Приложение стартует в рабочей зоне — открываем список проектов. */
async function openProjects(page: Page): Promise<void> {
  await page.getByTestId('app-nav-desktop').getByTestId('app-tab-projects').click();
}

test('эпиграф добавляется инструментом, живёт в тексте и снимается', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedEditorPrefs(page, { mode: 'markup' });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Пустого места «под эпиграф» нет: ни цитаты, ни кнопки-приглашения.
  await expect(page.getByTestId('chapter-epigraph')).toHaveCount(0);
  await expect(page.getByTestId('chapter-epigraph-add')).toHaveCount(0);

  // Рейл инструментов свёрнут по умолчанию — раскрываем его так же, как автор:
  // кнопкой «Показать инструменты форматирования». Свёрнутый рейл — одна кнопка,
  // и это намеренно: пока эпиграф не нужен, он ничем себя не выдаёт.
  await page.getByRole('button', { name: 'Показать инструменты форматирования' }).click();

  // Инструмент главы живёт в рейле рядом с иллюстрацией.
  const epigraphTool = page.getByTestId('editor-epigraph');
  await expect(epigraphTool).toBeVisible();
  await epigraphTool.click();

  await expect(page.getByTestId('chapter-epigraph-form')).toBeVisible();
  await page.getByTestId('chapter-epigraph-text').fill(EPIGRAPH_TEXT);
  await page.getByTestId('chapter-epigraph-source-input').fill(EPIGRAPH_SOURCE);
  await page.getByTestId('chapter-epigraph-save').click();
  await expect(page.getByTestId('chapter-epigraph-form')).toHaveCount(0);

  // Сохранённый эпиграф показывается цитатой с подписью — внутри рамки текста.
  const epigraph = page.getByTestId('chapter-epigraph');
  await expect(epigraph).toContainText(EPIGRAPH_TEXT);
  await expect(page.getByTestId('chapter-epigraph-source')).toContainText(EPIGRAPH_SOURCE);
  const frame = page.getByTestId('chapter-text-frame');
  await expect(frame.getByTestId('chapter-epigraph')).toBeVisible();

  // Эпиграф — поле книги, а не состояние экрана: после перезагрузки он на месте.
  await gotoApp(page);
  await expect(page.getByTestId('chapter-epigraph')).toContainText(EPIGRAPH_TEXT);

  // Правка — с самого эпиграфа: «изменить» проявляется при наведении.
  await page.getByTestId('chapter-epigraph').hover();
  await page.getByTestId('chapter-epigraph-edit').click();
  await expect(page.getByTestId('chapter-epigraph-form')).toBeVisible();
  await page.getByTestId('chapter-epigraph-remove').click();

  // Снятый эпиграф не оставляет ни цитаты, ни приглашения на её месте.
  await expect(page.getByTestId('chapter-epigraph')).toHaveCount(0);
  await expect(page.getByTestId('chapter-epigraph-add')).toHaveCount(0);
  await expect(page.getByTestId('editor-epigraph')).toBeVisible();
});

test('HTML-выгрузка печатает эпиграф как blockquote с подписью', async ({ page }) => {
  await seedBook(page, {
    ...BOOK,
    chapters: [{ ...BOOK.chapters[0], epigraph: { text: EPIGRAPH_TEXT, source: EPIGRAPH_SOURCE } }],
  });
  await gotoApp(page);
  await openProjects(page);

  await page.getByRole('button', { name: 'Экспорт' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'HTML (.html)' }).click(),
  ]);

  const path = await download.path();
  const html = readFileSync(path!, 'utf8');

  expect(html).toContain('class="epigraph"');
  expect(html).toContain(EPIGRAPH_TEXT);
  expect(html).toContain(`— ${EPIGRAPH_SOURCE}`);
});
