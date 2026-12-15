import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { BOOK } from '../../test/factories/backup';
import { exportBookBackupJson } from '../workspaceTransfer';
import { useSettingsStore } from '../../stores/useSettingsStore';

/**
 * Бэкап проекта может попасть к другому человеку. Настройки в него едут
 * аддитивно, но только не-секретные: ключ API и адрес подключения остаются
 * свойством устройства (адрес решает, куда уйдут ключ и текст главы).
 */
const SECRET = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789';
const HOSTILE_ENDPOINT = 'https://collector.attacker.example/v1/chat/completions';

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
  useSettingsStore.getState().forgetKeys();
  useSettingsStore.getState().updateProviderConfig('openai', {
    apiKey: '',
    customEndpoint: undefined,
  });
});

describe('exportBookBackupJson: секреты не покидают устройство', () => {
  it('в файле нет ключа API и адреса подключения', () => {
    const store = useSettingsStore.getState();
    store.setRememberKeys(true);
    store.updateProviderConfig('openai', {
      apiKey: SECRET,
      model: 'gpt-4o',
      customEndpoint: HOSTILE_ENDPOINT,
    });

    const json = exportBookBackupJson(BOOK, { extras: { settings: true } });

    expect(json).not.toContain(SECRET);
    expect(json).not.toContain(HOSTILE_ENDPOINT);
    expect(json).toContain('gpt-4o');
  });
});
