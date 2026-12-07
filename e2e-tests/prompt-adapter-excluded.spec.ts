import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, registerStorageCleanup, seedBook, type BookFixture } from './fixtures/book';
import { enableExpertMode } from './fixtures/ui-mode';

/**
 * Диалог «Детали → Агенты → Адаптировать» показывает только тех агентов, чей
 * промпт переписывать можно.
 *
 * У `entityExtractor` и `continuityChecker` схема ответа не плоская: адаптер
 * переписал бы ключи, которые код читает по именам. Поэтому их нет в списке
 * (чекбокс, который нельзя нажать, читался бы как баг), а над списком стоит
 * плашка-объяснение. Смета и «Все встроенные» считаются по тому же списку —
 * цифра в диалоге совпадает с тем, что реально уйдёт в модель.
 */

const BOOK: BookFixture = {
  id: 'adapter-excluded-book-1',
  title: 'Соль и пепел',
  genre: 'Мистика',
  synopsis: 'Книга для проверки списка агентов в адаптации промптов.',
  chapters: [
    {
      id: 'adapter-excluded-ch-1',
      number: 1,
      title: 'Глава 1: Ночь',
      plan: 'Смотритель выходит на берег.',
      content: 'Ночь пахла солью и пеплом.',
    },
  ],
};

/** Ключ API включает кнопку «Адаптировать»: без него она заблокирована. */
async function seedApiKey(page: Page): Promise<void> {
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.apiKeys] });
  await page.addInitScript(key => {
    window.localStorage.setItem(key as string, JSON.stringify({ deepseek: 'sk-e2e-test' }));
  }, STORAGE_KEYS.apiKeys);
}

test('в списке адаптации нет агентов со строгой JSON-схемой', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedApiKey(page);
  await seedBook(page, BOOK);
  await enableExpertMode(page);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Детали', exact: true }).click();
  await page.getByRole('tab', { name: 'Агенты', exact: true }).click();

  await page.getByRole('button', { name: 'Адаптировать', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: `Адаптация промптов под книгу «${BOOK.title}»` })
  ).toBeVisible();

  // Плашка объясняет, почему этих агентов в списке нет.
  const excluded = page.getByTestId('prompt-adapter-excluded');
  await expect(excluded).toBeVisible();
  await expect(excluded).toContainText('Не адаптируются');
  await expect(excluded).toContainText('строгая JSON-схема');

  // Их промпты переписывать нельзя — в списке их нет.
  await expect(page.getByRole('checkbox', { name: /Хранитель мира/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Контролер непрерывности/ })).toHaveCount(0);

  // А обычные агенты остались — иначе фильтр срезал бы лишнее.
  await expect(page.getByRole('checkbox', { name: /Мастер прозы/ })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Литературный критик/ })).toBeVisible();

  // Смета считается по отфильтрованному списку: один пакетный вызов.
  await expect(page.getByText(/≈ 1 вызов/)).toBeVisible();
});
