import { describe, it, expect, beforeEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { STORAGE_KEYS } from '../../utils/storageKeys';

describe('useVolumePrefsStore', () => {
  beforeEach(() => {
    vi.resetModules();
    stubWebStorage();
  });

  it('по умолчанию включены только слова', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    expect(useVolumePrefsStore.getState().formats).toEqual(['words']);
  });

  it('слова нельзя выключить', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    useVolumePrefsStore.getState().toggleFormat('words');

    expect(useVolumePrefsStore.getState().formats).toEqual(['words']);
  });

  it('включает и выключает дополнительные счётчики в каноническом порядке', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    useVolumePrefsStore.getState().toggleFormat('authorSheets');
    useVolumePrefsStore.getState().toggleFormat('charsWithSpaces');

    expect(useVolumePrefsStore.getState().formats).toEqual([
      'words',
      'charsWithSpaces',
      'authorSheets',
    ]);

    useVolumePrefsStore.getState().toggleFormat('charsWithSpaces');

    expect(useVolumePrefsStore.getState().formats).toEqual(['words', 'authorSheets']);
  });

  it('сохраняет выбор в хранилище и читает его при новой загрузке', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    useVolumePrefsStore.getState().setFormats(['authorSheets']);
    const stored = localStorage.getItem(STORAGE_KEYS.volumeCounters);
    expect(stored).toContain('authorSheets');

    vi.resetModules();
    const reloaded = await import('../useVolumePrefsStore');
    expect(reloaded.useVolumePrefsStore.getState().formats).toEqual(['words', 'authorSheets']);
  });
});
