import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

const BOOK: BookFixture = {
  id: 'create-flow-book',
  title: 'Уже существующая книга',
  genre: 'Проза',
  synopsis: 'Книга для проверки выбора способа создания.',
  chapters: [{ id: 'create-flow-ch-1', number: 1, title: 'Глава 1', content: 'Текст.' }],
};

test('«Создать книгу» предлагает быстрый старт или мастер; быстрый старт — название и тип в один клик', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-tab-projects').click();

  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  const dialog = page.getByTestId('create-book-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('create-book-mode-quick')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('create-book-mode-wizard')).toBeVisible();
  await expect(page.getByTestId('quick-start-submit')).toBeDisabled();

  await page.getByTestId('quick-start-title').fill('Тихий рассказ');
  await page.getByTestId('quick-start-kind-story').click();
  await expect(page.getByTestId('quick-start-kind-story')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('quick-start-submit').click();

  const editor = page.getByTestId('chapter-rich-editor');
  await expect(editor).toBeVisible();
  await expect(page.getByTestId('chapter-title-field')).toHaveValue('Глава 1');

  await page.getByTestId('app-tab-projects').click();
  await expect(
    page.locator('[data-testid^="project-title-"]').filter({ hasText: 'Тихий рассказ' })
  ).toBeVisible();
});

test('в лёгком режиме мастер — короткий экран «О книге» с деталями, без ИИ-данных и числа глав', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.localStorage.setItem('orichalc-logos-interface-complexity-v1', 'light');
  });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-tab-projects').click();

  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();

  await expect(page.getByRole('button', { name: /Шаг 1 из 1/ })).toBeVisible();
  await expect(page.getByTestId('wizard-title-input')).toBeVisible();
  await expect(page.getByTestId('wizard-kind-novel')).toBeVisible();
  // В лёгком режиме нет ни переключателя ИИ-режимов, ни его полей.
  await expect(page.getByTestId('wizard-mode-ai')).toHaveCount(0);
  await expect(page.getByTestId('wizard-book-idea-open')).toHaveCount(0);
  await expect(page.getByTestId('wizard-chapter-count')).toHaveCount(0);
  await expect(page.getByTestId('wizard-details')).toHaveCount(0);

  await page.getByTestId('wizard-details-toggle').click();
  await expect(page.getByTestId('wizard-details')).toBeVisible();
  await expect(page.getByTestId('wizard-synopsis-input')).toBeVisible();
  await expect(page.getByTestId('wizard-genres-pick')).toBeVisible();

  await page.getByTestId('wizard-title-input').fill('Лёгкая книга');
  await page.getByTestId('wizard-finish').click();
  await expect(page.getByTestId('wizard-finish')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('chapter-rich-editor')).toBeVisible();
});


test('в «Мне помогает ИИ» число глав не спрашивается, пока план строится по ходу', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await page.getByTestId('app-tab-projects').click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await page.getByTestId('create-book-mode-wizard').click();
  await page.getByTestId('create-book-open-wizard').click();

  await page.getByTestId('wizard-mode-assist').click();
  await page.getByTestId('wizard-title-input').fill('Помощники без лишних вопросов');
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByRole('button', { name: /Шаг 2 из 4/ })).toBeVisible();
  await expect(page.getByTestId('wizard-chapter-count')).toHaveCount(0);
  await expect(page.getByTestId('wizard-chapter-count-unspecified')).toBeVisible();

  // Явно попросили структуру — только тогда появляется ориентир по главам.
  await page.getByTestId('wizard-outline-agent').click();
  await expect(page.getByTestId('wizard-chapter-count')).toBeVisible();
});
