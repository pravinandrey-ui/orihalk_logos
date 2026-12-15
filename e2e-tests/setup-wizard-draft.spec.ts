import { test, expect } from './fixtures/app';
import { type Page } from '@playwright/test';
import {
  gotoApp,
  readIndexedDbValue,
  readRecordValue,
  seedBook,
  waitForIndexedDbValue,
} from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';

/**
 * Мастер создания книги — не одноразовая форма: значимый ввод автосохраняется
 * в книгу-черновик, закрытие ничего не спрашивает, а «Продолжить настройку»
 * возвращает мастер на сохранённом шаге вместе с введёнными данными.
 *
 * Черновик — схема v3: кроме текста шага он держит набор промптов, режимы этапов
 * и свои агенты. Ввод ищется по `wizard-title-input`: плитка названия —
 * единственное поле шага, и тест-идентификатор устойчивее плейсхолдера.
 */
const TITLE = 'Хроники Пепельной марки';

const BOOK = {
  id: 'book-draft-fixture',
  title: 'Книга основы',
  genre: 'фэнтези',
  synopsis: 'Книга, с которой открывается раздел «Книги».',
  chapters: [{ id: 'ch-1', title: 'Пролог', plan: 'Вводная сцена.', content: '' }],
};

/** Открывает мастер настройки новой книги из раздела «Книги». */
async function openWizard(page: Page): Promise<void> {
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Книги', exact: true })
    .click();
  await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
  await expect(page.getByRole('button', { name: /Шаг 1 из 4/ })).toBeVisible();
}

test('черновик мастера переживает закрытие вместе с набором и этапами', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  // 1. Значимый ввод — название книги.
  const titleInput = page.getByTestId('wizard-title-input');
  await titleInput.fill(TITLE);

  // 2. Набор промптов и состав этапов: то, что раньше терялось при возврате.
  await page.getByTestId('wizard-prompt-set-select').click();
  await page.getByRole('option', { name: 'Детектив и процедурал' }).click();
  const status = page.getByTestId('wizard-draft-status');
  await expect(status).toContainText('Черновик сохраняется');

  // Полный контур проверяем в явном режиме «ИИ пишет»: дефолт мастера — «Я пишу сам».
  await page.getByTestId('wizard-mode-ai').click();
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  // В «ИИ пишет» — полный контур; «Применить этапы жанра» теперь не нужен.
  await expect(page.getByTestId('wizard-step-row-critique')).toBeVisible();
  await expect(page.getByTestId('wizard-step-row-revision')).toBeVisible();
  // Сняли «Критику» руками: это решение автора, и оно должно пережить закрытие.
  await page.getByRole('button', { name: 'Убрать этап «Критика»' }).click();
  await expect(page.getByTestId('wizard-step-row-critique')).toHaveCount(0);
  // Ждём факт записи: в индексе книг появляется сохранённый шаг черновика
  // (`buildBookIndexEntry` в utils/storage.ts). Два «Далее» — шаг 2 (с нуля).
  await waitForIndexedDbValue(page, STORAGE_KEYS.booksIndex, '"wizardDraft":{"step":2');
  const indexRaw = await readIndexedDbValue(page, STORAGE_KEYS.booksIndex);
  const draftMeta = JSON.parse(indexRaw).find(
    (item: { title?: string }) => item.title === TITLE
  ) as { id?: string } | undefined;
  expect(draftMeta?.id).toBeTruthy();
  // Дискретные решения пишутся сразу, без дебаунса набора текста: ждём запись
  // состава в документ книги, иначе Escape успеет раньше правки.
  await expect
    .poll(async () => {
      const record = await readRecordValue(page, 'books', draftMeta!.id!);
      return record ? (JSON.parse(record).wizardDraft?.fields?.steps ?? []) : [];
    }, { timeout: 5_000 })
    .toEqual(['plan', 'text', 'revision', 'world']);

  // 3. Закрытие ничего не спрашивает — мастер просто уходит.
  await page.keyboard.press('Escape');
  await expect(status).toHaveCount(0);

  // 4. В «Книгах» появился черновик с номером сохранённого шага.
  await expect(page.getByText('Мастер не завершён').first()).toBeVisible();
  await expect(page.getByText(/шаг \d+ из \d+ · сохранено/)).toBeVisible();

  // 5. Вход в черновик — кнопка «Мастер» его карточки: тот же мастер, шаг сохранён.
  await page.getByRole('button', { name: 'Мастер', exact: true }).first().click();
  await expect(page.getByTestId('wizard-draft-status')).toBeVisible();

  // 6. Мастер открылся на сохранённом шаге, и правка состава на месте: «Критика»
  // была снята автором, полный дефолт её не вернул. Явный выбор режима сохранён.
  await expect(page.getByTestId('wizard-step-row-critique')).toHaveCount(0);
  await expect(page.getByTestId('wizard-step-row-revision')).toBeVisible();
  await expect(page.getByTestId('wizard-world-last-badge')).toBeVisible();

  // 7. Название, режим и набор промптов вернулись тоже: два «Назад» до «Идеи и стиля».
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Назад' }).click();
  }
  await expect(page.getByTestId('wizard-title-input')).toHaveValue(TITLE);
  await expect(page.getByTestId('wizard-mode-ai')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('wizard-prompt-set-label')).toHaveText('Детектив и процедурал');
});

test('reload сразу после смены шага, этапов и канала не теряет их', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  await page.getByTestId('wizard-title-input').fill(TITLE);
  await page.getByTestId('wizard-mode-ai').click();
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Далее' }).click();
  }
  await expect(page.getByRole('button', { name: /Шаг 3 из 4/ })).toBeVisible();

  // Три дискретных действия подряд и сразу перезагрузка: раньше они жили
  // в окне дебаунса 800 мс, и черновик возвращал прежний шаг, этапы и канал.
  await page.getByTestId('wizard-channel-premium').click();
  await page.getByRole('button', { name: 'Убрать этап «Критика»' }).click();
  await page.getByRole('button', { name: 'Далее' }).click();
  await expect(page.getByRole('button', { name: /Шаг 4 из 4/ })).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });
  await page
    .getByRole('navigation')
    .getByRole('button', { name: 'Книги', exact: true })
    .click();
  await page.getByRole('button', { name: 'Мастер', exact: true }).first().click();

  await expect(page.getByRole('button', { name: /Шаг 4 из 4/ })).toBeVisible();
  // Один «Назад»: с шага «Запуск» на шаг «Как работают агенты», где и живёт канал.
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page.getByRole('button', { name: /Шаг 3 из 4/ })).toBeVisible();
  await expect(page.getByTestId('wizard-channel-premium')).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(page.getByTestId('wizard-step-row-critique')).toHaveCount(0);
  await expect(page.getByTestId('wizard-step-row-revision')).toBeVisible();
  // Возврат к первому шагу: явно выбранный режим пережил перезагрузку.
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Назад' }).click();
  }
  await expect(page.getByTestId('wizard-mode-ai')).toHaveAttribute('aria-checked', 'true');
});

test('повторный вход в мастер предлагает продолжить черновик из Библиотеки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedBook(page, BOOK);
  await gotoApp(page);
  await openWizard(page);

  await page.getByTestId('wizard-title-input').fill(TITLE);
  await expect(page.getByTestId('wizard-draft-status')).toContainText('Черновик сохраняется');

  // Крестик закрывает мастер (как и Escape в предыдущем тесте) и чистит форму.
  await page.getByTestId('dialog-close').click();
  await expect(page.getByTestId('wizard-draft-offer')).toHaveCount(0);

  // Но черновик остался в Библиотеке: новый вход предлагает продолжить его,
  // а не заставляет искать карточку с кнопкой «Мастер».
  await openWizard(page);
  const offer = page.getByTestId('wizard-draft-offer');
  await expect(offer).toBeVisible();
  await expect(offer).toContainText(TITLE);

  await offer.getByTestId('wizard-draft-offer-resume').click();
  await expect(page.getByTestId('wizard-draft-status')).toBeVisible();
  await expect(page.getByTestId('wizard-title-input')).toHaveValue(TITLE);
});
