import { getString, readVersioned } from './localStore';
import { STORAGE_KEYS } from './storageKeys';
import { THEME_SCHEMA_VERSION } from './storageMigrations';

export type Theme = 'light' | 'dark';

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/** Применяет тему к <html>: класс `dark` + color-scheme для нативных элементов. */
export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
}

/** Тема из хранилища (через активный слой чтения): `null`, если её нет. */
function readStoredTheme(): Theme | null {
  // Новый конверт `{ version, data }` либо прежняя простая строка ('light' | 'dark').
  const stored =
    readVersioned<Theme>({
      key: STORAGE_KEYS.theme,
      currentVersion: THEME_SCHEMA_VERSION,
    }).data ?? getString(STORAGE_KEYS.theme);
  return isTheme(stored) ? stored : null;
}

/** Системная тема — фолбэк, когда пользователь ничего не выбирал. */
function readSystemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function readInitialTheme(): Theme {
  return readStoredTheme() ?? readSystemTheme();
}

/**
 * Тема **до** гидратации хранилища: читает ещё не мигрированный localStorage и
 * сразу красит документ, чтобы загрузочный экран не мигнул светлым. После
 * импорта сторов (`useThemeStore`) тема применяется заново — уже из
 * гидрированного кэша, то есть авторитетно.
 */
export function applyBootTheme(): void {
  applyTheme(readInitialTheme());
}
