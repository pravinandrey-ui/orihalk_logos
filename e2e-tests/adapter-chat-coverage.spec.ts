import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * Чат-адаптер считает по адаптируемому составу, а не по всему пайплайну.
 *
 * Раньше счёт шёл по всем агентам этапов, поэтому «Хранитель мира» (строгая
 * JSON-схема, адаптация запрещена) каждый раз попадал в «Пропущены: … — модель не
 * вернула их по строгой схеме» — то есть в ошибку канала, которой не было, да ещё
 * с обещанием «можно адаптировать через API», где он тоже не адаптируется.
 */

const BOOK: BookFixture = {
  id: 'adapter-chat-book',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга для проверки чат-адаптера.',
  chapters: [{ id: 'ac-ch-1', number: 1, title: 'Глава 1: Прилив', content: 'Море молчало.' }],
};

/** Длинный текст: короткие ответы адаптер отбрасывает как усечённые, а правило
 * «Сенсорная деталь» в исходнике обязано сохраниться в ответе (иначе адаптация
 * отвергается как потерявшая политику сенсорики). */
const LONG_PROMPT =
  'Сенсорная деталь — критерий, а не квота. ' +
  'Пиши прозу точно, без штампов, держи ритм и точку зрения. '.repeat(200);

const ADAPTED_JSON = JSON.stringify(
  {
    outliner: { systemPrompt: LONG_PROMPT },
    writer: { systemPrompt: LONG_PROMPT },
    critic: { systemPrompt: LONG_PROMPT },
    reviser: { systemPrompt: LONG_PROMPT },
  },
  null,
  2
);

async function openLaunchStep(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Книги', exact: true }).click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();
  await expect(page.getByTestId('wizard-title-input')).toBeVisible();

  await page.getByTestId('wizard-title-input').fill('Пепел и звёзды');
  // Проверяем полный контур: по умолчанию мастер теперь в «Я пишу сам».
  await page.getByTestId('wizard-mode-ai').click();
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 4 из 4/ })).toBeVisible();
}

test('чат-адаптер не выдаёт запрет адаптации за пропуск агента', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openLaunchStep(page);

  await page.getByRole('checkbox', { name: /Адаптировать промпты под книгу/ }).check();
  await page.getByTestId('wizard-adapter-channel-external').click();

  const assist = page.getByTestId('adapter-chat-assist');
  await expect(assist).toBeVisible();

  // Исключённые агенты названы один раз и с причиной — они не «пропущены».
  const blocked = page.getByTestId('adapter-chat-blocked');
  await expect(blocked).toBeVisible();
  await expect(blocked).toContainText('Хранитель мира');
  await expect(blocked).toContainText('строгая JSON-схема');

  // В полном контуре адаптируются все этапы, кроме «Мира».
  await expect(assist.getByText('Агентов в промпте: 4')).toBeVisible();

  await page.getByTestId('adapter-chat-answer').fill(ADAPTED_JSON);
  await expect(page.getByTestId('adapter-chat-status')).toContainText('Готово промптов: 4 из 4');

  // Раз все адаптируемые агенты вернулись, «Пропущены» появляться не должно.
  await expect(page.getByTestId('adapter-chat-skipped')).toHaveCount(0);
});
