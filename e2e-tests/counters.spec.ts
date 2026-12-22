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
 * Счётчики объёма: основной — авторские листы; знаки и слова включаются
 * вручную.
 *
 * Настройка одна на приложение (`useVolumePrefsStore`), поэтому переключение в
 * меню футера редактора сразу меняет счётчики под текстом. Проверяем, что выбор
 * переживает перезагрузку — иначе настройка была бы «одноразовой».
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

test('счётчики объёма: по умолчанию авторские листы, дополнительные включаются и сохраняются', async ({
  page,
}) => {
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
  // По умолчанию виден только основной счётчик — авторские листы.
  await expect(counter).toContainText('а.л.');
  await expect(counter).not.toContainText(`${CHARS} знака`);
  await expect(counter).not.toContainText(`${WORDS} слов`);

  // Меню выбора счётчиков остаётся открытым (пункты — чекбоксы): включаем
  // слова и знаки, затем снова выключаем слова.
  await counter.click();
  const wordsItem = page.getByRole('menuitemcheckbox', { name: 'Слова' });
  await wordsItem.click();
  await expect(counter).toContainText(`${WORDS} слов`);
  await page.getByRole('menuitemcheckbox', { name: 'Знаки с пробелами' }).click();
  await expect(counter).toContainText(`${CHARS} знака`);
  await wordsItem.click();
  await page.keyboard.press('Escape');
  await expect(counter).not.toContainText(`${WORDS} слов`);
  await expect(counter).toContainText(`${CHARS} знака`);
  await expect(page.getByTestId('chapter-tree-position')).toHaveText(`1 из 1`);
  await expect(page.getByTestId('book-volume')).toHaveCount(0);

  // Запись в драйвер отложенная (дебаунс), а перезагрузка её не ждёт: сначала
  // убеждаемся, что выбранный набор реально улёгся в хранилище.
  await waitForIndexedDbValue(page, STORAGE_KEYS.volumeCounters, 'charsWithSpaces');

  // Перезагрузка: настройка читается из хранилища, набор остаётся прежним.
  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('counter-picker')).not.toContainText(`${WORDS} слов`);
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

  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-interface-tab-counters').click();

  const settings = page.getByTestId('volume-counters-settings');
  await expect(settings).toBeVisible();
  await expect(settings.getByTestId('volume-counters-preview')).toContainText('а.л.');
  await expect(settings.getByTestId('volume-counters-preview')).not.toContainText('знаков');

  // Включаем слова, затем отключаем авторские листы — они больше не последний
  // выбранный счётчик, и кнопка становится доступной.
  await settings.getByTestId('counter-toggle-words').click();
  await expect(settings.getByTestId('volume-counters-preview')).toContainText('слов');
  await settings.getByTestId('counter-toggle-authorSheets').click();
  await expect(settings.getByTestId('volume-counters-preview')).not.toContainText('а.л.');

  await page.getByRole('navigation').getByRole('button', { name: 'Текст', exact: true }).click();
  await expect(page.getByTestId('counter-picker')).not.toContainText('а.л.');
  await expect(page.getByTestId('counter-picker')).toContainText('слов');
});
