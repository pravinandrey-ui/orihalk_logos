import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { BookFixture, gotoApp, seedBook } from './fixtures/book';

/**
 * ИИ-полировка саммари больше не завязана на API: у диалога есть переключатель
 * «API / Внешний чат». Внешний режим показывает промпт и поле ответа, разбирает
 * JSON и пишет результат в книгу — без ключа провайдера и без запросов к модели.
 */

function filler(prefix: string, words: number): string {
  return Array.from({ length: words }, (_, index) => `${prefix}${index % 9}`).join(' ');
}

const BOOK: BookFixture = {
  id: 'summary-ai-book',
  title: 'Тихий причал',
  genre: 'Современная проза',
  synopsis: 'Рыбак возвращается в город, из которого уехал двадцать лет назад.',
  chapters: [
    {
      id: 'sai-ch-1',
      number: 1,
      title: 'Возвращение',
      summary: 'Марк сходит с парома и находит дом отца заколоченным.',
      content: filler('причал', 900),
    },
    {
      id: 'sai-ch-2',
      number: 2,
      title: 'Разговор',
      summary: 'Марк узнаёт от соседки, почему отец перестал выходить в море.',
      content: filler('море', 900),
    },
    {
      id: 'sai-ch-3',
      number: 3,
      title: 'Отплытие',
      summary: 'Марк чинит лодку и выходит в море на рассвете.',
      content: filler('рассвет', 400),
    },
  ],
};

async function openSummary(page: Page): Promise<void> {
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
  await page.getByRole('button', { name: 'Саммари произведения' }).click();
}

test('ИИ-полировка саммари применяет ответ внешнего чата', async ({ page }) => {
  await openSummary(page);

  const dialog = page.getByRole('dialog', { name: 'Саммари произведения' });
  await expect(dialog.getByTestId('work-summary-ai')).toBeVisible();

  // Внешний чат не тратит API — режим доступен и без ключа провайдера.
  await dialog.getByRole('button', { name: 'Внешний чат', exact: true }).click();

  const response = dialog.getByTestId('work-summary-external-response');
  await expect(response).toBeVisible();
  await expect(dialog.getByTestId('work-summary-copy-prompt')).toBeVisible();

  const apply = dialog.getByTestId('work-summary-ai-apply');
  await expect(apply).toBeDisabled();

  await response.fill(
    JSON.stringify({
      body: 'Рыбак возвращается в родной город, чинит лодку и выходит в море — круг замыкается.',
      styleNotes: 'Сдержанная проза, короткие абзацы, много тишины между репликами.',
    })
  );
  await expect(dialog.getByText(/Ответ разобран/)).toBeVisible();
  await expect(apply).toBeEnabled();

  await apply.click();

  // Тело саммари заменено ответом чата, над ним — бейдж «полировано ИИ».
  const body = dialog.getByTestId('work-summary-body');
  await expect(body).toContainText('круг замыкается');
  await expect(body.getByText('полировано ИИ')).toBeVisible();
  await expect(dialog.getByText(/Сдержанная проза, короткие абзацы/)).toBeVisible();
});
