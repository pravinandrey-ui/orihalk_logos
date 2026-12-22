import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/app';
import { gotoApp, seedBook, type BookFixture } from './fixtures/book';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import type { ChatBrowserProfile } from '../src/utils/chatBrowserProfile';
import { presetChatBrowserProfile } from '../src/utils/chatUaProfiles';

/**
 * Настройки «Браузер чатов» в настольной оболочке. Мост подменяется целиком:
 * main-process в e2e нет, но именно через `bridge.open` профиль доходит до чата.
 */
const BOOK: BookFixture = {
  id: 'chat-browser-settings-book',
  title: 'Настройки браузера чатов',
  genre: 'Проза',
  synopsis: 'Книга для проверки профиля встроенного браузера.',
  chapters: [{ id: 'chat-browser-ch-1', number: 1, title: 'Пролог', plan: '', content: 'Тихий вечер.' }],
};

interface BridgeCall {
  method: 'open' | 'openCustom';
  id: string;
  profile: ChatBrowserProfile | null;
}

interface TestWindow extends Window {
  orihalkDesktop: unknown;
  __chatBridgeCalls: BridgeCall[];
}

async function installBridge(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: Array<{ method: 'open' | 'openCustom'; id: string; profile: unknown }> = [];
    const ok = () => Promise.resolve({ ok: true });
    const bridge = {
      isDesktop: true,
      openChat: (_id: string) => ok(),
      chat: {
        open: (id: string, profile?: unknown) => {
          calls.push({ method: 'open', id, profile: profile ?? null });
          return ok();
        },
        openCustom: (url: string, profile?: unknown) => {
          calls.push({ method: 'openCustom', id: url, profile: profile ?? null });
          return ok();
        },
        close: () => undefined,
        navigate: () => ok(),
        environment: () => Promise.resolve(null),
        profiles: () => Promise.resolve([]),
        forget: () => ok(),
        forgetAll: () => ok(),
        openExternal: () => ok(),
        setBounds: () => undefined,
        hide: () => undefined,
        action: () => undefined,
        onState: () => undefined,
      },
      qwen: { run: () => ok(), cancel: () => undefined, onEvent: () => undefined },
    };
    const target = window as unknown as TestWindow;
    target.orihalkDesktop = bridge;
    target.__chatBridgeCalls = calls as TestWindow['__chatBridgeCalls'];
  });
}

async function seedProfiles(
  page: Page,
  profiles: Record<string, ChatBrowserProfile>,
  favorite: string
): Promise<void> {
  await page.addInitScript(
    ([profilesKey, favoriteKey, profilesJson, favoriteId]) => {
      window.localStorage.setItem(profilesKey as string, profilesJson as string);
      window.localStorage.setItem(favoriteKey as string, favoriteId as string);
    },
    [
      STORAGE_KEYS.chatBrowserProfiles,
      STORAGE_KEYS.externalFavoriteChat,
      JSON.stringify(profiles),
      favorite,
    ]
  );
}

async function openChatAndSettings(page: Page): Promise<void> {
  await page.getByTestId('action-bar-chat').click();
  await page.getByTestId('app-tab-settings').click();
  await page.getByTestId('settings-expert-chats-toggle').click();
  await expect(page.getByTestId('chat-browser-profile-card')).toBeVisible();
}

async function bridgeCalls(page: Page): Promise<BridgeCall[]> {
  return page.evaluate(() => (window as unknown as TestWindow).__chatBridgeCalls);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedBook(page, BOOK);
  await installBridge(page);
});

test('выбор macOS меняет Platform и WebGL, «Сохранить и применить» доходит до bridge.open', async ({
  page,
}) => {
  await seedProfiles(page, { qwen: presetChatBrowserProfile('windows') }, 'qwen');
  await gotoApp(page);
  await openChatAndSettings(page);

  const card = page.getByTestId('chat-browser-profile-card');
  await expect(card.getByTestId('chat-browser-platform')).toHaveValue('Win32');

  await page
    .getByRole('group', { name: 'Представление браузера' })
    .getByRole('button', { name: 'macOS · Chrome' })
    .click();

  await expect(card.getByTestId('chat-browser-platform')).toHaveValue('MacIntel');
  await expect(card.getByTestId('chat-browser-webgl-vendor')).toHaveValue(/Apple/);
  await expect(card.getByTestId('chat-browser-webgl-renderer')).toHaveValue(/Apple/);
  // Пресет меняет весь паспорт, а не только platform/UA.
  await expect(card.getByTestId('chat-browser-locale')).toHaveValue('ru-RU');
  await expect(card.getByTestId('chat-browser-languages')).toHaveValue(/ru-RU/);
  await expect(card.getByTestId('chat-browser-timezone')).toHaveValue('Europe/Moscow');
  await expect(card.getByTestId('chat-browser-screen-width')).toHaveValue('1512');
  await expect(card.getByTestId('chat-browser-screen-height')).toHaveValue('982');
  await expect(card.getByTestId('chat-browser-cpu')).toHaveValue('8');
  await expect(card.getByTestId('chat-browser-memory')).toHaveValue('8');
  await expect(card.getByTestId('chat-browser-passport-ua')).toContainText('Macintosh');

  await page.evaluate(() => {
    (window as unknown as TestWindow).__chatBridgeCalls.length = 0;
  });
  await card.getByTestId('chat-browser-save').click();

  await expect.poll(async () => (await bridgeCalls(page)).length).toBe(1);
  const [call] = await bridgeCalls(page);
  expect(call.method).toBe('open');
  expect(call.id).toBe('qwen');
  expect(call.profile).toMatchObject({
    preset: 'mac',
    platform: 'MacIntel',
    locale: 'ru-RU',
    timezone: 'Europe/Moscow',
  });
  expect(call.profile?.webglRenderer).toContain('Apple');
});

test('карточка читает профиль открытого чата, а не первого чата реестра', async ({ page }) => {
  await seedProfiles(
    page,
    {
      giga: presetChatBrowserProfile('windows'),
      qwen: presetChatBrowserProfile('mac'),
    },
    'qwen'
  );
  await gotoApp(page);
  await openChatAndSettings(page);

  const card = page.getByTestId('chat-browser-profile-card');
  await expect(card.getByTestId('chat-browser-platform')).toHaveValue('MacIntel');
  await expect(card.getByTestId('chat-browser-webgl-vendor')).toHaveValue(/Apple/);
});

test('правка окружения у «Как в системе» уводит в custom и собирает UA', async ({
  page,
}) => {
  await seedProfiles(page, { qwen: presetChatBrowserProfile('windows') }, 'qwen');
  await gotoApp(page);
  await openChatAndSettings(page);

  const card = page.getByTestId('chat-browser-profile-card');
  const presets = page.getByRole('group', { name: 'Представление браузера' });
  await presets.getByRole('button', { name: 'Как в системе' }).click();
  await expect(card.getByTestId('chat-browser-user-agent')).toHaveCount(0);

  await card.getByTestId('chat-browser-timezone').fill('Europe/Kyiv');
  await expect(card.getByTestId('chat-browser-user-agent')).toHaveValue(/Windows NT/);
  await expect(presets.getByRole('button', { name: 'Свой user-agent' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await page.evaluate(() => {
    (window as unknown as TestWindow).__chatBridgeCalls.length = 0;
  });
  await card.getByTestId('chat-browser-save').click();
  await expect.poll(async () => (await bridgeCalls(page)).length).toBe(1);
  const [call] = await bridgeCalls(page);
  expect(call.profile).toMatchObject({ preset: 'custom', timezone: 'Europe/Kyiv' });
  expect(call.profile?.userAgent).toContain('Windows NT');
});

test('кнопка «Сохранить и применить» остаётся на виду при прокрутке карточки', async ({
  page,
}) => {
  await seedProfiles(page, { qwen: presetChatBrowserProfile('windows') }, 'qwen');
  await gotoApp(page);
  await openChatAndSettings(page);

  const card = page.getByTestId('chat-browser-profile-card');
  const save = card.getByTestId('chat-browser-save');
  await card.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();

  // Уводим поля карточки вверх: sticky-шапка держит действие в зоне видимости.
  await card.getByTestId('chat-browser-webgl-renderer').scrollIntoViewIfNeeded();
  await expect(card.getByTestId('chat-browser-webgl-renderer')).toBeInViewport();
  await expect(save).toBeInViewport();
});

test('свой user-agent: генерация заполняет поля и держит UA согласованным с Platform', async ({
  page,
}) => {
  await seedProfiles(page, { qwen: presetChatBrowserProfile('windows') }, 'qwen');
  await gotoApp(page);
  await openChatAndSettings(page);

  const card = page.getByTestId('chat-browser-profile-card');
  await page
    .getByRole('group', { name: 'Представление браузера' })
    .getByRole('button', { name: 'Свой user-agent' })
    .click();

  await card.getByTestId('chat-browser-generate-env').click();
  await expect(card.getByTestId('chat-browser-user-agent')).toHaveValue(/Chrome\/131/);
  await expect(card.getByTestId('chat-browser-locale')).toHaveValue('ru-RU');
  await expect(card.getByTestId('chat-browser-webgl-vendor')).not.toHaveValue('');

  await page.getByTestId('chat-browser-generator-browser').getByRole('button', { name: 'Edge' }).click();
  await card.getByTestId('chat-browser-generate-ua').click();
  await expect(card.getByTestId('chat-browser-user-agent')).toHaveValue(/Windows NT.*Edg\//);

  // Правка Platform уводит в custom и пересобирает UA вместе с WebGL.
  await card.getByTestId('chat-browser-platform').fill('MacIntel');
  await expect(card.getByTestId('chat-browser-user-agent')).toHaveValue(/Macintosh/);
  await expect(card.getByTestId('chat-browser-webgl-vendor')).toHaveValue(/Apple/);

  await card.getByTestId('chat-browser-save').click();
  await expect.poll(async () => (await bridgeCalls(page)).length).toBeGreaterThan(1);
  const last = (await bridgeCalls(page)).at(-1);
  expect(last?.profile?.preset).toBe('custom');
  expect(last?.profile?.platform).toBe('MacIntel');
  expect(last?.profile?.locale).toBe('ru-RU');
  expect(last?.profile?.userAgent).toContain('Macintosh');
});
