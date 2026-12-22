import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * «Архитектор книги» во внешнем чате — полноценный канал, а не деградация.
 *
 * Раньше структуру можно было получить только через API: без ключа мастер молча
 * создавал книгу без названий глав. Теперь на шаге «Запуск» есть сегмент канала,
 * промпт для чата и разбор ответа тем же парсером, что у API-пути. Проверяем
 * главное: вставленный ответ разбирается сам и названия доезжают до книги — без
 * единого запроса к провайдеру.
 */

const BOOK: BookFixture = {
  id: 'wizard-structure-chat-book',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга для проверки структуры из чата.',
  chapters: [{ id: 'wsc-ch-1', number: 1, title: 'Глава 1: Прилив', content: 'Море молчало.' }],
};

const OUTLINE_JSON = JSON.stringify(
  {
    chapters: [
      { title: 'Тихий берег', plan: 'Герой возвращается в порт после долгой разлуки.' },
      { title: 'Возвращение', plan: 'Порт встречает героя иначе, чем он помнит.' },
    ],
  },
  null,
  2
);

async function openWizard(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();
  await expect(page.getByTestId('wizard-title-input')).toBeVisible();
}

test('структура книги из внешнего чата разбирается в мастере и создаёт главы', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await seedBook(page, BOOK);

  // Ни одного POST к провайдеру: канал структуры — чат, ключ не нужен.
  const apiCalls: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    if (/api\.deepseek\.com|api\.openai\.com|openrouter\.ai|\/api\/proxy|\/api\/chat/i.test(
      request.url()
    )) {
      apiCalls.push(request.url());
    }
  });

  await gotoApp(page);
  await openWizard(page);
  await page.getByTestId('wizard-mode-ai').click();

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  await page.getByRole('button', { name: 'Далее' }).click();
  // Структуру просим явно: по умолчанию мастер строит планы по ходу.
  await page.getByTestId('wizard-outline-agent').click();
  await page.getByRole('button', { name: 'Далее' }).click();
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByRole('button', { name: /Шаг 4 из 4/ })).toBeVisible();

  // Без ключа канал структуры стартует с настройки «Внешний чат».
  await expect(page.getByTestId('wizard-structure-channel-external')).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  const answer = page.getByTestId('structure-chat-answer');
  await expect(answer).toBeVisible();
  await answer.fill(OUTLINE_JSON);

  // Разбор идёт сам, кнопка остаётся входом «Разобрать заново».
  await expect(page.getByTestId('structure-chat-status')).toContainText('Готово глав: 2 из');
  await expect(page.getByTestId('structure-chat-unparsed')).toHaveCount(0);

  // Мастер пишет книгу-черновик сам, поэтому подпись финальной кнопки зависит от
  // того, создаём мы книгу или завершаем уже начатую настройку. Ищем внутри окна:
  // под ним живёт кнопка «Создать книгу» списка книг.
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Создать книгу|Завершить настройку/ })
    .click();

  // Названия из чата — в книге, а не заглушки «Глава 1».
  await expect(page.getByText('Тихий берег').first()).toBeVisible();
  await expect(page.getByText('Возвращение').first()).toBeVisible();
  expect(apiCalls).toEqual([]);
});
