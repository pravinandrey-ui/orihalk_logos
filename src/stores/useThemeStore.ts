import { create } from 'zustand';
import { readInitialTheme, applyTheme, THEMES, type Theme } from '../utils/theme';
import { writeVersioned } from '../utils/localStore';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { THEME_SCHEMA_VERSION } from '../utils/storageMigrations';

export type { Theme };
export { applyTheme };

interface ThemeState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

// Модуль импортируется после `initStorage()` (см. `boot.ts`), поэтому тема
// читается из уже гидрированного кэша; до гидратации её применяет `applyBootTheme`.
const initialTheme = readInitialTheme();
applyTheme(initialTheme);

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,

  setTheme: theme => {
    applyTheme(theme);
    writeVersioned(STORAGE_KEYS.theme, THEME_SCHEMA_VERSION, theme);
    // Дублирование в localStorage — только для заставки: `applyBootTheme`
    // должен увидеть «Глубину» до гидратации IndexedDB.
    try {
      globalThis.localStorage?.setItem(
        STORAGE_KEYS.theme,
        JSON.stringify({ version: THEME_SCHEMA_VERSION, data: theme })
      );
    } catch {
      /* приватный режим: основной слой всё равно записан */
    }
    set({ theme });
  },

  // Быстрый цикл по всем темам в порядке витрины.
  toggleTheme: () => {
    const current = THEMES.indexOf(get().theme);
    get().setTheme(THEMES[(current + 1) % THEMES.length]);
  },
}));
