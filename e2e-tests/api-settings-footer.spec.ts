import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';

/**
 * «Ключи и модели API»: действия закреплены в футере, а
 * «Экономия токенов» и «Библия и непрерывность» свёрнуты по умолчанию.
 *
 * Проверяем именно то, из-за чего диалог переделывали: «Готово» больше не нужно
 * искать прокруткой, проверка ключа живёт в блоке моделей одной кнопкой, а
 * длинные вторичные настройки не раздувают тело диалога.
 */

const BOOK: BookFixture = {
  id: 'api-settings-book-1',
  title: 'Тихий порт',
  genre: 'Мистика',
  synopsis: 'Книга для проверки футера настроек API.',
  chapters: [
    {
      id: 'api-settings-ch-1',
      number: 1,
      title: 'Глава 1: Прилив',
      content: 'Море молчало всю ночь.',
    },
  ],
};

test('футер настроек API виден всегда, а секции свёрнуты по умолчанию', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 640 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  // Вход только через меню книги и настроек: «Ключи и модели API».
  await page.getByRole('button', { name: 'Меню книги и настроек' }).click();
  await page.getByRole('menuitem', { name: /Ключи и модели API/ }).click();

  await expect(
    page.getByRole('heading', { name: 'Ключи и модели API' })
  ).toBeVisible();

  const done = page.getByRole('button', { name: 'Готово' });
  // Главная кнопка блока моделей — одна: она и проверяет ключ, и приносит список.
  const verify = page.getByTestId('provider-models-verify');

  // Независимо от прокрутки тела диалога «Готово» остаётся на экране; проверка
  // ключа живёт в блоке моделей внутри тела и просто не дублируется в футере.
  await expect(done).toBeInViewport();
  await expect(verify).toBeVisible();
  await expect(verify).toHaveText(/Проверить и получить модели/);
  await expect(page.getByRole('button', { name: /Проверить ключ/ })).toHaveCount(0);
  await expect(page.getByTestId('api-settings-test-status')).toBeVisible();

  // «Экономия токенов» свёрнута: есть превью и тоггл в состоянии expanded=false.
  const tokenSection = page.getByTestId('api-settings-token-saving');
  const tokenPreview = tokenSection.getByText(/гейт качества · глубина контекста/);
  await expect(tokenPreview).toBeVisible();
  await expect(tokenSection.getByRole('button', { expanded: false })).toHaveCount(1);

  await tokenSection.getByRole('button', { expanded: false }).click();
  await expect(tokenSection.getByRole('button', { expanded: true })).toHaveCount(1);
  await expect(tokenSection.getByText(/Переиспользовать контекст между вызовами/)).toBeVisible();
  await expect(tokenPreview).toHaveCount(0);

  // «Библия и непрерывность» тоже свёрнута; после прокрутки до неё футер на месте.
  const bibleSection = page.getByTestId('api-settings-bible');
  await expect(bibleSection.getByRole('button', { expanded: false })).toHaveCount(1);
  await bibleSection.scrollIntoViewIfNeeded();
  await expect(bibleSection).toBeInViewport();
  await expect(done).toBeInViewport();
});

test('экономия токенов настраивается в карточке провайдера, дефолты — ниже', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('button', { name: 'Меню книги и настроек' }).click();
  await page.getByRole('menuitem', { name: /Ключи и модели API/ }).click();

  // Блок экономии стоит в карточке провайдера: у локального сервера кэш префикса
  // и параллельность выключают, не трогая облачные модели.
  const providerSaving = page.getByTestId('provider-token-saving');
  await expect(providerSaving).toBeVisible();

  // По умолчанию провайдер читает общие значения — ключа в его карте нет.
  await expect(page.getByTestId('provider-token-saving-default')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(providerSaving.getByRole('checkbox')).toHaveCount(0);

  // «Свои значения» раскрывают четыре тумблера и живут в карте провайдера.
  await page.getByTestId('provider-token-saving-own').click();
  await expect(page.getByTestId('provider-token-saving-own')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(providerSaving.getByRole('checkbox')).toHaveCount(4);

  // Вкладка провайдера может быть любой — берём тумблер внутри карточки.
  const cachingToggle = providerSaving.getByRole('checkbox').nth(1);
  await cachingToggle.click();
  await expect(cachingToggle).toBeChecked();

  // Возврат к дефолтам удаляет карту провайдера, а не копирует значения.
  await page.getByTestId('provider-token-saving-default').click();
  await expect(page.getByTestId('provider-token-saving-default')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect(providerSaving.getByRole('checkbox')).toHaveCount(0);

  // Общая секция осталась ниже как «Значения по умолчанию».
  await expect(page.getByTestId('api-settings-token-saving')).toBeVisible();
});
