import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatBrowserProfile } from '../chatBrowserProfile';

/**
 * Путь «Сохранить и применить»: карточка пишет профиль в хранилище и зовёт
 * `applyProfile` стора, тот открывает тот же chatId через bridge и передаёт
 * свежий профиль. Проверяем именно границу bridge — без неё настройка выглядит
 * сохранённой, но открытый чат остаётся в старом окружении.
 */
type OpenCall = { id: string; profile: ChatBrowserProfile | undefined };

const H = vi.hoisted(() => ({
  opens: [] as OpenCall[],
  showError: vi.fn(),
  showSuccess: vi.fn(),
}));

vi.mock('../toast', () => ({
  showError: (...args: unknown[]) => H.showError(...args),
  showSuccess: (...args: unknown[]) => H.showSuccess(...args),
}));

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  } as Storage;
}

let store: typeof import('../../stores/useEmbeddedChatStore')['useEmbeddedChatStore'];
let profileApi: typeof import('../chatBrowserProfile');
let generator: typeof import('../chatUaProfiles');

beforeEach(async () => {
  H.opens.length = 0;
  H.showError.mockClear();
  H.showSuccess.mockClear();
  const chat = {
    open: vi.fn(async (id: string, profile?: ChatBrowserProfile) => {
      H.opens.push({ id, profile });
      return { ok: true };
    }),
    openCustom: vi.fn(async (url: string, profile?: ChatBrowserProfile) => {
      H.opens.push({ id: `custom:${url}`, profile });
      return { ok: true };
    }),
    close: vi.fn(),
  };
  vi.stubGlobal('window', { orihalkDesktop: { isDesktop: true, chat } });
  vi.stubGlobal('localStorage', memoryStorage());
  vi.resetModules();
  store = (await import('../../stores/useEmbeddedChatStore')).useEmbeddedChatStore;
  profileApi = await import('../chatBrowserProfile');
  generator = await import('../chatUaProfiles');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Точно та пара вызовов, что делает кнопка «Сохранить и применить». */
const saveLikeCard = (profile: ChatBrowserProfile) => {
  profileApi.applyChatBrowserProfileToAll(['giga', 'deepseek', 'qwen', 'custom'], profile);
  return store.getState().applyProfile();
};

describe('сохранение профиля браузера чатов', () => {
  it('после сохранения mac-пресета открытый чат переоткрывается с mac-профилем', async () => {
    store.setState({ chatId: 'qwen', customUrl: null, prompt: 'p', expanded: true });
    const mac = generator.presetChatBrowserProfile('mac');

    await expect(saveLikeCard(mac)).resolves.toBe(true);

    expect(H.opens).toHaveLength(1);
    expect(H.opens[0].id).toBe('qwen');
    expect(H.opens[0].profile).toMatchObject({
      preset: 'mac',
      platform: 'MacIntel',
      locale: 'ru-RU',
      timezone: 'Europe/Moscow',
    });
    // Для пресета UA собирается main из platform (поле userAgent пустое).
    const effectiveUa = generator.userAgentForChatProfile(H.opens[0].profile!);
    expect(generator.parseChatUserAgent(effectiveUa!).platform).toBe('mac');
    expect(H.opens[0].profile!.webglVendor).toContain('Apple');
    expect(H.showError).not.toHaveBeenCalled();
  });

  it('сгенерированное кастомное окружение доходит до bridge.open', async () => {
    store.setState({ chatId: 'qwen', customUrl: null, prompt: '', expanded: true });
    const custom = generator.generateChatEnvironment({ platform: 'windows', browser: 'edge' });

    await expect(saveLikeCard(custom)).resolves.toBe(true);

    expect(H.opens).toHaveLength(1);
    expect(H.opens[0].profile).toMatchObject({
      preset: 'custom',
      platform: 'Win32',
      locale: 'ru-RU',
    });
    expect(H.opens[0].profile!.userAgent).toContain('Edg/');
  });

  it('свой адрес применяет профиль через openCustom', async () => {
    store.setState({ chatId: 'custom', customUrl: 'https://chat.example.com/', prompt: 'p' });
    const mac = generator.presetChatBrowserProfile('mac');

    await expect(saveLikeCard(mac)).resolves.toBe(true);

    expect(H.opens).toHaveLength(1);
    expect(H.opens[0].id).toBe('custom:https://chat.example.com/');
    expect(H.opens[0].profile?.platform).toBe('MacIntel');
  });
});
