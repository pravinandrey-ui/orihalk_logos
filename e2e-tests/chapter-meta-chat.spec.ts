import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { openContextSection } from './fixtures/contextPanel';

/**
 * «Паспорт главы» во внешнем чате.
 *
 * Паспорт (название, итог, идеи) — задание служебного агента `chapterMeta`.
 * Раньше при внешнем канале автору доставался только тост «скопировать промпт»,
 * и применить ответ было некуда. Теперь в «Контексте главы» есть постоянный
 * вход: открывается чат с промптом, ответ применяется тем же парсером, что в API.
 */

const BOOK: BookFixture = {
  id: 'chapter-meta-chat-book',
  title: 'Паспорт в чате',
  genre: 'Мистика',
  synopsis: 'Книга для проверки паспорта главы во внешнем чате.',
  generationChannel: 'external',
  chapters: [
    {
      id: 'chapter-meta-chat-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Герой находит письмо.',
      content: 'Герой нашёл письмо без подписи и долго смотрел на пустой конверт.',
    },
  ],
};

test('паспорт главы при внешнем канале открывается в чате из «Контекста главы»', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);

  const apiCalls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const url = request.url();
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai|\/api\/proxy|\/api\/chat/i.test(url)) {
      apiCalls.push(url);
    }
  });

  await gotoApp(page);

  await expect(page.getByTestId('workspace-sidebar')).toBeVisible();

  // Вход живёт в разделе «Идеи для продолжения»: паспорт — это название, итог
  // и идеи, то есть продолжение той же темы.
  await openContextSection(page, /Идеи для продолжения/);

  // Постоянный вход: без него тост живёт пару секунд и паспорт уже не собрать.
  const entry = page.getByTestId('chapter-meta-chat-entry');
  await expect(entry).toBeVisible();
  await entry.click();

  const chat = page.getByTestId('chapter-meta-chat');
  await expect(chat).toBeVisible();
  await expect(chat).toContainText('Скопируйте промпт');
  await expect(chat.getByRole('button', { name: 'Применить' })).toBeVisible();

  expect(apiCalls).toEqual([]);
});
