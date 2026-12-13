import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Настройки API: v2 — базовая схема, архивный формат v1 не читается.
 *
 * Ключевое обещание: секреты живут отдельно (`apiKeys`) и попадают в память
 * только если автор попросил их запомнить; настройки без ключа в хранилище не
 * пишутся вовсе.
 */

let local: Storage;

beforeEach(() => {
  vi.resetModules();
  ({ local } = stubWebStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('настройки API v2', () => {
  it('на чистой установке — deepseek/openrouter и ключей в памяти нет', async () => {
    const { useSettingsStore } = await import('../useSettingsStore');
    const state = useSettingsStore.getState();

    expect(state.settings.defaultProvider).toBe('deepseek');
    expect(state.settings.fallbackProvider).toBe('openrouter');
    expect(state.settings.deepseek.model).toBe('deepseek-chat');
    expect(state.settings.deepseek.apiKey).toBe('');
    expect(state.rememberKeys).toBe(false);
  });

  it('уважает явный выбор автора в сохранённых настройках', async () => {
    local.setItem(
      STORAGE_KEYS.settings,
      JSON.stringify({
        version: 2,
        openai: { model: 'gpt-4o' },
        defaultProvider: 'openai',
        fallbackProvider: 'none',
        rememberKeys: false,
      })
    );

    const { useSettingsStore } = await import('../useSettingsStore');
    const state = useSettingsStore.getState();

    expect(state.settings.defaultProvider).toBe('openai');
    expect(state.settings.fallbackProvider).toBe('none');
    expect(state.settings.openai.model).toBe('gpt-4o');
    expect(state.rememberKeys).toBe(false);
  });

  it('читает запомненный ключ из отдельного ключа `apiKeys`', async () => {
    local.setItem(
      STORAGE_KEYS.settings,
      JSON.stringify({ version: 2, defaultProvider: 'deepseek', rememberKeys: true })
    );
    local.setItem(STORAGE_KEYS.apiKeys, JSON.stringify({ deepseek: 'sk-saved' }));

    const { useSettingsStore } = await import('../useSettingsStore');
    const state = useSettingsStore.getState();

    expect(state.settings.deepseek.apiKey).toBe('sk-saved');
    expect(state.rememberKeys).toBe(true);
  });

  it('игнорирует архивный формат v1: настроек и ключей из него нет', async () => {
    local.setItem(
      'ai_author_api_settings',
      JSON.stringify({
        openai: { apiKey: 'sk-legacy', model: 'gpt-4o' },
        defaultProvider: 'openai',
        fallbackProvider: 'none',
      })
    );

    const { useSettingsStore } = await import('../useSettingsStore');
    const state = useSettingsStore.getState();

    // Приложение не притворяется, что перенесло эти данные: действуют дефолты.
    expect(state.settings.defaultProvider).toBe('deepseek');
    expect(state.settings.openai.apiKey).toBe('');
    expect(state.rememberKeys).toBe(false);
    // Архивный ключ не переписывается: чужие данные не трогаем.
    expect(local.getItem('ai_author_api_settings')).not.toBeNull();
  });

  it('нормализует режим отладки: мусор и неизвестные агенты отброшены', async () => {
    local.setItem(
      STORAGE_KEYS.settings,
      JSON.stringify({
        version: 2,
        // `enabled` строкой — не «включено»: битое сохранение не включает отладку.
        modelDebug: { enabled: 'yes', agents: ['bibleCompactor', 'writer', 42, 'bibleCompactor'] },
      })
    );

    const { useSettingsStore } = await import('../useSettingsStore');
    const state = useSettingsStore.getState();

    expect(state.modelDebug.enabled).toBe(false);
    expect(state.modelDebug.agents).toEqual(['bibleCompactor']);
  });

  it('нормализует запомненные модели агентов: неизвестный агент и провайдер отброшены', async () => {
    local.setItem(
      STORAGE_KEYS.settings,
      JSON.stringify({
        version: 2,
        agentModels: {
          bibleCompactor: { provider: 'local', model: 'qwen2.5:7b' },
          writer: { provider: 'local', model: 'x' },
          workSummarizer: { provider: 'no-such-provider', model: 'y' },
          chapterMeta: 'мусор',
        },
      })
    );

    const { useSettingsStore } = await import('../useSettingsStore');
    const state = useSettingsStore.getState();

    expect(state.agentModels).toEqual({
      bibleCompactor: { provider: 'local', model: 'qwen2.5:7b' },
    });
  });

  it('запоминает и забывает модель агента', async () => {
    const { useSettingsStore } = await import('../useSettingsStore');
    const store = useSettingsStore.getState();

    store.rememberAgentModel('chapterMeta', { provider: 'local', model: 'qwen2.5:7b' });
    expect(useSettingsStore.getState().agentModels.chapterMeta).toEqual({
      provider: 'local',
      model: 'qwen2.5:7b',
    });

    store.forgetAgentModel('chapterMeta');
    expect(useSettingsStore.getState().agentModels.chapterMeta).toBeUndefined();
  });

  it('запоминает ключ при явной просьбе и снимает его при `/forget`', async () => {
    const { useSettingsStore } = await import('../useSettingsStore');

    useSettingsStore.getState().setRememberKeys(true);
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'sk-new' });

    expect(JSON.parse(local.getItem(STORAGE_KEYS.apiKeys) as string).deepseek).toBe('sk-new');

    useSettingsStore.getState().forgetKeys();

    expect(local.getItem(STORAGE_KEYS.apiKeys)).toBeNull();
    expect(useSettingsStore.getState().settings.deepseek.apiKey).toBe('');
  });
});
