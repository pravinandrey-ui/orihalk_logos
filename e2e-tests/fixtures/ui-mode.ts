import { expect, type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../../src/utils/storageKeys';
import { registerStorageCleanup } from './storage';

/**
 * Режим интерфейса в e2e.
 *
 * По умолчанию приложение стартует в **простом** режиме: «Аналитика» и «Детали»
 * (мастерская промптов, свои агенты, библиотека) скрыты. Спека, которая
 * проверяет эти разделы, обязана сначала включить экспертный режим — иначе она
 * ищет вкладку, которой в этом режиме нет.
 *
 * Режим сидится в localStorage до загрузки приложения, как книга в
 * `fixtures/book.ts`: так тест не зависит от того, успел ли отрисоваться
 * `ActionBar`, и работает и на десктопе, и на телефоне.
 */

/** Кладёт режим в localStorage до старта приложения. */
export async function setUiMode(page: Page, mode: 'simple' | 'expert' = 'expert'): Promise<void> {
  // Режим — привычка устройства: тест, который её меняет, её же и убирает.
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.uiMode], dbKeys: [STORAGE_KEYS.uiMode] });

  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key as string, JSON.stringify({ version: 1, data: value }));
    },
    [STORAGE_KEYS.uiMode, mode] as [string, string]
  );
}

/** Включает экспертный режим — короткая запись для спек «Деталей» и «Аналитики». */
export async function enableExpertMode(page: Page): Promise<void> {
  await setUiMode(page, 'expert');
}

/**
 * Переключает режим из меню профиля и проверяет атрибут: пользовательский вход
 * режима должен работать, а не только сид.
 *
 * Режим живёт в разделе «Оформление» меню профиля тумблером (`Switch`), а не
 * пунктом меню с галочкой: тумблер переключается на месте и не закрывает
 * список, а подпись остаётся на виду.
 */
export async function toggleUiMode(page: Page): Promise<void> {
  const root = page.locator('html');
  const before = await root.getAttribute('data-mode');
  const next = before === 'expert' ? 'simple' : 'expert';

  await page.getByTestId('header-profile-menu').click();
  await page
    .getByTestId('header-ui-mode')
    .getByRole('switch', { name: 'Экспертный режим' })
    .click();

  await expect(root).toHaveAttribute('data-mode', next);
  await page.keyboard.press('Escape');
}
