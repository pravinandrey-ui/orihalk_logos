import { create } from 'zustand';
import { readVersioned, writeVersioned } from '../utils/localStore';
import { STORAGE_KEYS } from '../utils/storageKeys';
import {
  CounterFormat,
  DEFAULT_COUNTER_FORMATS,
  normalizeCounterFormats,
} from '../utils/volumeCounters';

/**
 * Префы счётчиков объёма. Одно хранилище на футер редактора, дерево глав,
 * аналитику и «Настройки → Интерфейс»: изменение видно сразу во всех местах.
 *
 * Основной счётчик — авторские листы, но любой можно скрыть; последний
 * оставшийся счётчик не отключается, чтобы объём не исчез из интерфейса целиком.
 */
const VOLUME_PREFS_VERSION = 1;

// `readVersioned` не бросает: битый JSON и отсутствующий ключ дают `data: null`,
// поэтому чтение безопасно и на boot, и в юнит-тестах.
function readInitialFormats(): CounterFormat[] {
  const { data } = readVersioned<CounterFormat[]>({
    key: STORAGE_KEYS.volumeCounters,
    currentVersion: VOLUME_PREFS_VERSION,
  });
  return normalizeCounterFormats(data ?? DEFAULT_COUNTER_FORMATS);
}

interface VolumePrefsState {
  formats: CounterFormat[];
  setFormats: (formats: ReadonlyArray<CounterFormat>) => void;
  toggleFormat: (format: CounterFormat) => void;
}

export const useVolumePrefsStore = create<VolumePrefsState>((set, get) => ({
  formats: readInitialFormats(),

  setFormats: formats => {
    const next = normalizeCounterFormats(formats);
    writeVersioned(STORAGE_KEYS.volumeCounters, VOLUME_PREFS_VERSION, next);
    set({ formats: next });
  },

  toggleFormat: format => {
    const current = get().formats;
    if (current.includes(format)) {
      if (current.length === 1) return;
      get().setFormats(current.filter(item => item !== format));
      return;
    }
    get().setFormats([...current, format]);
  },
}));
