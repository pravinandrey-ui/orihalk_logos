import { describe, expect, it, vi } from 'vitest';
import {
  applyChatBrowserProfileToAll,
  defaultChatBrowserProfile,
  getChatBrowserProfile,
  getChatBrowserProfiles,
  normalizeChatBrowserProfile,
  saveChatBrowserProfile,
} from '../chatBrowserProfile';
import { STORAGE_KEYS } from '../storageKeys';

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  } as Storage;
}

describe('chatBrowserProfile', () => {
  it('по умолчанию — Windows Chrome с русской локалью', () => {
    const profile = defaultChatBrowserProfile();
    expect(profile.preset).toBe('windows');
    expect(profile.platform).toBe('Win32');
    expect(profile.timezone).toBe('Europe/Moscow');
    expect(profile.languages[0]).toBe('ru-RU');
  });

  it('битые значения не ломают профиль', () => {
    const profile = normalizeChatBrowserProfile({
      preset: 'unknown',
      languages: ['ru-RU', 42, ''],
      screenWidth: 100,
      hardwareConcurrency: 1000,
    });
    expect(profile.preset).toBe('windows');
    expect(profile.languages).toEqual(['ru-RU']);
    expect(profile.screenWidth).toBe(800);
    expect(profile.hardwareConcurrency).toBe(32);
  });

  it('хранит профиль по id чата и не смешивает чаты', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    saveChatBrowserProfile('qwen', { ...defaultChatBrowserProfile(), timezone: 'Asia/Tokyo' });
    expect(getChatBrowserProfile('qwen').timezone).toBe('Asia/Tokyo');
    expect(getChatBrowserProfile('deepseek').timezone).toBe('Europe/Moscow');
    expect(localStorage.getItem(STORAGE_KEYS.chatBrowserProfiles)).toContain('Asia/Tokyo');
  });

  it('«применить ко всем» пишет каждому id один профиль', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    const profile = { ...defaultChatBrowserProfile(), locale: 'en-US' };
    applyChatBrowserProfileToAll(['qwen', 'deepseek', 'custom'], profile);
    expect(Object.keys(getChatBrowserProfiles()).sort()).toEqual(['custom', 'deepseek', 'qwen']);
    expect(getChatBrowserProfile('custom').locale).toBe('en-US');
  });
});
