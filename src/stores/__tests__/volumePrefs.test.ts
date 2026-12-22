import { describe, it, expect, beforeEach, vi } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { STORAGE_KEYS } from '../../utils/storageKeys';

describe('useVolumePrefsStore', () => {
  beforeEach(() => {
    vi.resetModules();
    stubWebStorage();
  });

  it('по умолчанию показывает только авторские листы', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    expect(useVolumePrefsStore.getState().formats).toEqual(['authorSheets']);
  });

  it('не даёт выключить последний оставшийся счётчик', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    useVolumePrefsStore.getState().setFormats(['authorSheets']);
    useVolumePrefsStore.getState().toggleFormat('authorSheets');

    expect(useVolumePrefsStore.getState().formats).toEqual(['authorSheets']);
  });

  it('включает и выключает счётчики в каноническом порядке', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    useVolumePrefsStore.getState().toggleFormat('words');
    useVolumePrefsStore.getState().toggleFormat('charsWithSpaces');

    expect(useVolumePrefsStore.getState().formats).toEqual([
      'authorSheets',
      'charsWithSpaces',
      'words',
    ]);

    useVolumePrefsStore.getState().toggleFormat('authorSheets');
    expect(useVolumePrefsStore.getState().formats).toEqual(['charsWithSpaces', 'words']);

    useVolumePrefsStore.getState().toggleFormat('authorSheets');
    expect(useVolumePrefsStore.getState().formats).toEqual([
      'authorSheets',
      'charsWithSpaces',
      'words',
    ]);
  });

  it('сохраняет выбор в хранилище и читает его при новой загрузке', async () => {
    const { useVolumePrefsStore } = await import('../useVolumePrefsStore');

    useVolumePrefsStore.getState().setFormats(['authorSheets']);
    const stored = localStorage.getItem(STORAGE_KEYS.volumeCounters);
    expect(stored).toContain('authorSheets');

    vi.resetModules();
    const reloaded = await import('../useVolumePrefsStore');
    expect(reloaded.useVolumePrefsStore.getState().formats).toEqual(['authorSheets']);
  });
});
