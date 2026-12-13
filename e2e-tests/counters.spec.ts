import { expect, test } from './fixtures/app';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import {
  gotoApp,
  registerStorageCleanup,
  seedBook,
  waitForIndexedDbValue,
  type BookFixture,
} from './fixtures/book';

/**
 * Счётчики объёма: слова → знаки с пробелами → авторские листы.
 *
 * Настройка одна на приложение (`useVolumePrefsStore`), поэтому переключение в
 * меню футера редактора сразу меняет счётчики под текстом. В левой панели
 * объёма больше нет — там только позиция главы. Проверяем, что выбор переживает
 * перезагрузку — иначе настройка была бы «одноразовой».
 */

const CONTENT = 'Раз два три четыре пять';
const WORDS = 5;
const CHARS = CONTENT.length;

const BOOK: BookFixture = {
  id: 'counters-book',
  title: 'Счётчики объёма',
  genre: 'Проза',
  synopsis: 'Книга для проверки счётчиков объёма.',
  chapters: [
    {
      id: 'counters-ch-1',
      number: 1,
      title: 'Пролог',
      plan: 'Вводная сцена.',
      content: CONTENT,
    },
  ],
};

test('счётчики объёма переключаются и сохраняются после перезагрузки', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Префы счётчиков — часть окружения теста: убираем за собой в обоих хранилищах.
  registerStorageCleanup({
    localKeys: [STORAGE_KEYS.volumeCounters],
    dbKeys: [STORAGE_KEYS.volumeCounters],
  });
  await seedBook(page, BOOK);
  await gotoApp(page);

  const counter = page.getByTestId('counter-picker');
  await expect(counter).toBeVisible();
  await expect(counter).toContainText(`${WORDS} слов`);

  await counter.click();
  await page.getByRole('menuitemcheckbox', { name: 'Символы с пробелами' }).click();

  await expect(counter).toContainText(`${CHARS} знака`);
  await expect(page.getByTestId('chapter-tree-position')).toHaveText(`1 из 1`);
  await expect(page.getByTestId('book-volume')).toHaveCount(0);

  // Запись в драйвер отложенная (дебаунс), а перезагрузка её не ждёт: сначала
  // убеждаемся, что выбранный формат реально улёгся в хранилище.
  await waitForIndexedDbValue(page, STORAGE_KEYS.volumeCounters, 'charsWithSpaces');

  // Перезагрузка: настройка читается из хранилища, формат остаётся прежним.
  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('counter-picker')).toContainText(`${CHARS} знака`);
  await expect(page.getByTestId('chapter-tree-position')).toHaveText(`1 из 1`);
});

/**
 * Путь «Настройки → Счётчики»: карточка переехала из «Деталей» в общий раздел,
 * но пишет в тот же стор — переключение там видно в рабочей зоне.
 */
test('счётчики переключаются из Настроек и действуют в рабочей зоне', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  registerStorageCleanup({
    localKeys: [STORAGE_KEYS.volumeCounters],
    dbKeys: [STORAGE_KEYS.volumeCounters],
  });
  await seedBook(page, BOOK);
  await gotoApp(page);

  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();

  const settings = page.getByTestId('volume-counters-settings');
  await expect(settings).toBeVisible();
  await expect(settings.getByTestId('volume-counters-preview')).not.toContainText('а.л.');

  await settings.getByTestId('counter-toggle-authorSheets').click();
  await expect(settings.getByTestId('volume-counters-preview')).toContainText('а.л.');

  await page.getByRole('navigation').getByRole('button', { name: 'Написание', exact: true }).click();
  await expect(page.getByTestId('counter-picker')).toContainText('а.л.');
});
