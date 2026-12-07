import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Финализация книги при канале «Внешний чат».
 *
 * План завершения — это задание служебного агента (`finalizer`), поэтому он
 * ходит по тому же правилу, что этапы пайплайна: при внешнем канале диалог
 * собирает промпт и принимает ответ, а API не вызывается вовсе.
 */

const BOOK: BookFixture = {
  id: 'finale-chat-book',
  title: 'Финал в чате',
  genre: 'Мистика',
  synopsis: 'Книга для проверки финализации во внешнем чате.',
  generationChannel: 'external',
  chapters: [
    {
      id: 'finale-chat-ch-1',
      number: 1,
      title: 'Письмо',
      plan: 'Герой находит письмо без подписи.',
      content: 'Герой нашёл письмо без подписи и вышел к реке.',
    },
  ],
  plotLines: [
    {
      id: 'finale-chat-plot-1',
      name: 'Письмо без подписи',
      description: 'Кто отправил письмо и зачем.',
      status: 'in_progress',
      importance: 'main',
    },
  ],
};

test('план завершения при внешнем канале собирается в чате, а не в API', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);

  // Расход ключа — это POST к провайдеру или к прокси приложения.
  const apiCalls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const url = request.url();
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai|\/api\/proxy|\/api\/chat/i.test(url)) {
      apiCalls.push(url);
    }
  });

  await gotoApp(page);

  await page.getByRole('button', { name: /Дополнительные действия/ }).click();
  await page.getByRole('menuitem', { name: 'Генерация' }).hover();
  await page.getByRole('menuitem', { name: /Финализировать книгу/ }).click();

  const dialog = page.getByRole('dialog', { name: 'Финализация книги' });
  await expect(dialog).toBeVisible();

  // Сегмент канала виден на шаге режима: переключатель показывает, куда уйдёт план.
  await expect(dialog.getByTestId('finale-channel')).toBeVisible();

  await dialog.getByRole('button', { name: /^Закрытый/ }).click();
  await dialog.getByRole('button', { name: 'Составить план в чате' }).click();

  const chat = page.getByTestId('finale-chat-dialog');
  await expect(chat).toBeVisible();
  // Воронка чата: шаг «скопируйте промпт» и разбор ответа.
  await expect(chat).toContainText('Скопируйте промпт');
  await expect(chat.getByRole('button', { name: 'Применить' })).toBeVisible();
  // У служебного агента нет следующего этапа — второй CTA не предлагаем.
  await expect(
    chat.getByRole('button', { name: /Применить и продолжить пайплайн/ })
  ).toHaveCount(0);

  expect(apiCalls).toEqual([]);
});
