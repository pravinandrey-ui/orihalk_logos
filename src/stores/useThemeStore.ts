import { create } from 'zustand';
import { readInitialTheme, applyTheme, type Theme } from '../utils/theme';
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
    set({ theme });
  },

  toggleTheme: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
}));
