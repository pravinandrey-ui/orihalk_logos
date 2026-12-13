import { expect, test } from './fixtures/app';
import { type Page } from '@playwright/test';
import { APP_VERSION } from '../src/data/appReleases';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { gotoApp, waitForIndexedDbValue } from './fixtures/book';
import {
  mockLatestRelease,
  mockNoReleases,
  mockReleaseError,
  seedUpdatePrefs,
} from './fixtures/updates';

/**
 * «Настройки → О приложении»: карточка обновлений и установка приложения.
 *
 * Проверяем то, что легко сломать и что видит автор: статус проверки, заметки
 * релиза, три кнопки и тумблер, который переживает перезагрузку. Сеть — только
 * заглушкой (`api.github.com`). Канал service worker'а здесь недоступен (dev
 * или заблокированная регистрация), поэтому карточка обязана сказать об этом
 * прямо, а не обещать «подготовку в фоне».
 */

/**
 * Следующая версия за установленной.
 *
 * Литерал «0.6.0» в тесте старел вместе с приложением: как только версия
 * перевалила за него, карточка честно показывала «Актуальная версия», и тест
 * краснел не из-за дефекта. «Доступна версия» — это про релиз **новее**
 * установленного, поэтому версию считаем от `APP_VERSION`.
 */
function nextVersion(current: string): string {
  const [major, minor, patch] = current.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

/** Открывает «Настройки → О приложении». */
async function openAbout(page: Page): Promise<void> {
  await page.getByRole('navigation').getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByTestId('settings-nav-about').click();
  await expect(page.getByTestId('settings-about')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Фоновая проверка в тестах не нужна: каждая кнопка нажимается явно.
  await seedUpdatePrefs(page, { autoCheck: false, lastCheckAt: null });
  await gotoApp(page);
  await openAbout(page);
});

test('доступная версия: статус, заметки и три канала обновления', async ({ page }) => {
  const available = nextVersion(APP_VERSION);
  await mockLatestRelease(page, {
    version: available,
    notes: 'Карточка обновлений и установка приложения из браузера.',
  });

  await expect(page.getByTestId('update-card')).toBeVisible();
  await expect(page.getByTestId('update-installed')).toHaveText(APP_VERSION);

  await page.getByTestId('update-check').click();

  await expect(page.getByTestId('update-status')).toHaveText(`Доступна версия ${available}`);
  await expect(page.getByTestId('update-notes')).toContainText('установка приложения из браузера');

  // Три канала: применить (в вебе ждёт service worker), скачать и отложить.
  await expect(page.getByTestId('update-apply')).toBeVisible();
  await expect(page.getByTestId('update-download')).toHaveAttribute(
    'href',
    new RegExp(`releases/tag/v${available.replace(/\./g, '\\.')}$`)
  );
  await expect(page.getByTestId('update-later')).toBeEnabled();

  // Честное состояние канала: готовить обновление в фоне некому, поэтому
  // обещания «ещё готовится» быть не должно, а «Обновить» остаётся выключенной.
  await expect(page.getByTestId('update-channel-unavailable')).toContainText(
    'Канал обновления недоступен'
  );
  await expect(page.getByTestId('update-card')).not.toContainText('готовится в фоне');
  await expect(page.getByTestId('update-apply')).toBeDisabled();
});

test('актуальная версия: релизов ещё нет — это не ошибка', async ({ page }) => {
  await mockNoReleases(page);
  await page.getByTestId('update-check').click();
  await expect(page.getByTestId('update-status')).toHaveText('Актуальная версия');
  await expect(page.getByTestId('update-later')).toBeDisabled();
});

test('сбой проверки показывается инлайном, без тоста', async ({ page }) => {
  await mockReleaseError(page, 500);
  await page.getByTestId('update-check').click();

  await expect(page.getByTestId('update-error')).toContainText('Не удалось проверить обновления');
  // Тост поверх рукописи — второй слой для того же факта; про обновления его быть
  // не должно (чужие тосты приложения — не наше дело, поэтому фильтр по тексту).
  await expect(
    page.locator('[data-sonner-toast]').filter({ hasText: 'Не удалось проверить обновления' })
  ).toHaveCount(0);
});

test('тумблер автопроверки сохраняется после перезагрузки', async ({ page }) => {
  // Включение тумблера сразу проверяет версию — ответ задаём заглушкой.
  await mockLatestRelease(page, { version: APP_VERSION });

  const toggle = page.getByTestId('update-auto-check');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');

  // Запись отложенная: ждём её в IndexedDB, иначе перезагрузка её оборвёт.
  await waitForIndexedDbValue(page, STORAGE_KEYS.updates, '"autoCheck":true');

  await page.reload();
  await expect(page.getByTestId('boot-splash')).toHaveCount(0);
  await openAbout(page);
  await expect(page.getByTestId('update-auto-check')).toHaveAttribute('aria-checked', 'true');
});

test('кнопка установки появляется, когда браузер предложил установку', async ({ page }) => {
  // Блок установки живёт внутри карточки обновлений — его id `install-app-block`.
  const card = page.getByTestId('install-app-block');
  await expect(card).toBeVisible();
  // Без события Chrome кнопку не показываем — только подсказку по платформе.
  await expect(page.getByTestId('install-app-hint')).toBeVisible();

  await page.evaluate(() => {
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }));
  });

  await expect(page.getByTestId('install-app-button')).toBeVisible();
  await expect(page.getByTestId('install-app-hint')).toHaveCount(0);
});

/**
 * Electron: установщик уже стоит, `beforeinstallprompt` не приходит. Блок не
 * должен предлагать PWA и его браузерную подсказку; обновления — через меню
 * приложения и страницу релиза.
 */
test('в настольной сборке — версия сборки и обновления через меню/релиз', async ({ page }) => {
  await page.addInitScript(() => {
    const ok = async () => ({ ok: true });
    const noop = () => {};
    // Мост нужен целиком: карточки чатов на странице настроек читают профили.
    Object.defineProperty(window, 'orihalkDesktop', {
      value: {
        isDesktop: true,
        openChat: ok,
        chat: {
          open: ok,
          openCustom: ok,
          navigate: ok,
          environment: async () => null,
          profiles: async () => [],
          forget: ok,
          forgetAll: ok,
          openExternal: ok,
          setBounds: noop,
          hide: noop,
          close: noop,
          action: noop,
          onState: noop,
        },
        qwen: { run: ok, cancel: noop, onEvent: noop },
      },
      configurable: true,
    });
  });
  await page.reload();
  await openAbout(page);

  const install = page.getByTestId('install-app-block');
  await expect(install.getByTestId('install-app-status')).toHaveText(
    `Настольная сборка · версия ${APP_VERSION}`
  );
  await expect(page.getByTestId('install-app-button')).toHaveCount(0);
  await expect(page.getByTestId('install-app-hint')).toHaveCount(0);
  await expect(page.getByTestId('install-app-origin-hint')).toHaveCount(0);
  // Ссылка на релиз остаётся — это единственный канал обновления оболочки.
  await expect(page.getByTestId('install-app-releases')).toBeVisible();

  await expect(page.getByTestId('update-channel-unavailable')).toContainText(
    'меню приложения'
  );
  await expect(page.getByTestId('update-card')).not.toContainText('готовится в фоне');
});
