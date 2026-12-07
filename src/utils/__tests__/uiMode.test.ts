import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_UI_MODE,
  UI_MODE_ATTR,
  applyBootUiMode,
  applyUiMode,
  isUiMode,
  readStoredUiMode,
  resolveInitialMode,
  writeUiMode,
} from '../uiMode';
import { STORAGE_KEYS } from '../storageKeys';

/**
 * Режим интерфейса — привычка устройства, как плотность.
 *
 * Тест держит три обещания: по умолчанию **простой** режим (новая установка не
 * начинается с Промпт-мастерской), значение переживает перезагрузку через свой
 * ключ и применение идемпотентно (хук зовут несколько компонентов). «Что
 * скрыто» решает реестр `expertOnly` у вкладок — его проверяет
 * `components/layout/__tests__/appHeaderTabs.test.ts`.
 */

/** Минимальный `Storage`: только то, чем пользуется `localStore`. */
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

/** `<html>` с атрибутами: `applyUiMode` пишет только `data-mode`. */
function stubDocument(): { attrs: Map<string, string>; writes: () => number } {
  const attrs = new Map<string, string>();
  let writes = 0;
  vi.stubGlobal('document', {
    documentElement: {
      getAttribute: (name: string) => attrs.get(name) ?? null,
      setAttribute: (name: string, value: string) => {
        writes += 1;
        attrs.set(name, value);
      },
    },
  });
  return { attrs, writes: () => writes };
}

describe('значение режима', () => {
  it('по умолчанию — простой', () => {
    expect(DEFAULT_UI_MODE).toBe('simple');
  });

  it('принимает только два значения', () => {
    expect(isUiMode('simple')).toBe(true);
    expect(isUiMode('expert')).toBe(true);
    expect(isUiMode('full')).toBe(false);
    expect(isUiMode(null)).toBe(false);
  });
});

describe('хранение режима', () => {
  it('записанный режим читается обратно', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    expect(readStoredUiMode()).toBe('simple');

    writeUiMode('expert');
    expect(readStoredUiMode()).toBe('expert');

    writeUiMode('simple');
    expect(readStoredUiMode()).toBe('simple');
  });

  it('живёт в своём ключе, а не в общих настройках', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    writeUiMode('expert');
    expect(storage.getItem(STORAGE_KEYS.uiMode)).toContain('expert');
  });

  it('битое значение не ломает чтение', () => {
    const storage = fakeStorage();
    vi.stubGlobal('localStorage', storage);
    storage.setItem(STORAGE_KEYS.uiMode, '{не json');
    expect(readStoredUiMode()).toBe('simple');
  });
});

describe('применение режима', () => {
  it('пишет data-mode на <html>', () => {
    const { attrs } = stubDocument();
    applyUiMode('expert');
    expect(attrs.get(UI_MODE_ATTR)).toBe('expert');
    applyUiMode('simple');
    expect(attrs.get(UI_MODE_ATTR)).toBe('simple');
  });

  it('идемпотентно: повторное применение того же режима ничего не пишет', () => {
    const { attrs, writes } = stubDocument();
    applyUiMode('expert');
    applyUiMode('expert');
    applyUiMode('expert');
    expect(writes()).toBe(1);
    expect(attrs.get(UI_MODE_ATTR)).toBe('expert');
  });

  it('старт берёт сохранённый режим, а без записи — простой', () => {
    const { attrs } = stubDocument();
    applyBootUiMode();
    expect(attrs.get(UI_MODE_ATTR)).toBe('simple');

    vi.stubGlobal('localStorage', fakeStorage());
    writeUiMode('expert');
    vi.stubGlobal('document', {
      documentElement: {
        getAttribute: () => null,
        setAttribute: (name: string, value: string) => void attrs.set(name, value),
      },
    });
    applyBootUiMode();
    expect(attrs.get(UI_MODE_ATTR)).toBe('expert');
    expect(resolveInitialMode()).toBe('expert');
  });
});
