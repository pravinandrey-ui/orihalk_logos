import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * «Сброс настроек» и «удаление проектов» — разные действия.
 *
 * Сброс возвращает настройки приложения к чистой установке и снимает ключи,
 * но не должен ни читать, ни писать, ни удалять ключи книг и рукописей.
 * Проверяем это на sentinel-записях: если сброс когда-нибудь начнёт звать
 * `localStorage.clear()` или тронет индекс книг, тест упадёт.
 */
const MANUSCRIPT = 'Авторская рукопись: глава, которую нельзя терять при сбросе.';
const BOOKS_INDEX = JSON.stringify({ version: 1, books: [{ id: 'book-1', title: 'Рукопись' }] });
const SECRET = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789';

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('resetSettings: сброс без удаления проектов', () => {
  it('возвращает дефолты и забывает ключи, не трогая рукописи', async () => {
    const { local } = stubWebStorage({
      [STORAGE_KEYS.booksIndex]: BOOKS_INDEX,
      'manuscript-sentinel': MANUSCRIPT,
    });
    const clear = vi.spyOn(local, 'clear');
    const { useSettingsStore } = await import('../useSettingsStore');

    useSettingsStore.getState().setRememberKeys(true);
    useSettingsStore.getState().updateProviderConfig('openai', { apiKey: SECRET, model: 'gpt-4o' });
    useSettingsStore.getState().setContextDepth(9);
    expect(local.getItem(STORAGE_KEYS.apiKeys)).toContain(SECRET);

    useSettingsStore.getState().resetSettings();

    const state = useSettingsStore.getState();
    expect(state.settings.defaultProvider).toBe('deepseek');
    expect(state.settings.deepseek.apiKey).toBe('');
    expect(state.settings.openai.apiKey).toBe('');
    expect(state.contextDepth).toBe(3);
    expect(state.rememberKeys).toBe(false);
    expect(local.getItem(STORAGE_KEYS.apiKeys)).toBeNull();
    expect(local.getItem(STORAGE_KEYS.imageApiKeys)).toBeNull();

    // Рукописи и индекс книг остались ровно теми же байтами.
    expect(local.getItem('manuscript-sentinel')).toBe(MANUSCRIPT);
    expect(local.getItem(STORAGE_KEYS.booksIndex)).toBe(BOOKS_INDEX);
    expect(clear).not.toHaveBeenCalled();
  });
});
