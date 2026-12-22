import { getString, readVersioned } from './localStore';
import { STORAGE_KEYS } from './storageKeys';
import { THEME_SCHEMA_VERSION } from './storageMigrations';

export type Theme = 'light' | 'paper' | 'contrast' | 'dark' | 'slate' | 'depth';

export const THEMES: readonly Theme[] = [
  'light',
  'paper',
  'contrast',
  'dark',
  'slate',
  'depth',
];

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

/**
 * Применяет тему к <html>.
 *
 * «Глубина» — третья тема, а не отдельный переключатель: она всегда тёмная,
 * поэтому получает класс `dark` и атрибут `data-interface-variant="depth"`.
 * Светлая и тёмная сбрасывают атрибут в `classic`.
 */
export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const dark = theme === 'dark' || theme === 'slate' || theme === 'depth';
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-interface-variant', theme === 'depth' ? 'depth' : 'classic');
}

/**
 * Прямое чтение localStorage: нужно заставке до гидратации IndexedDB и как
 * страховка для только что выбранной третьей темы.
 */
function readLocalTheme(): Theme | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEYS.theme);
    if (!raw) return null;
    if (isTheme(raw)) return raw;
    const parsed = JSON.parse(raw) as { data?: unknown } | null;
    return isTheme(parsed?.data) ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Тема из хранилища (через активный слой чтения): `null`, если её нет. */
function readStoredTheme(): Theme | null {
  // Новый конверт `{ version, data }` либо прежняя простая строка.
  const stored =
    readVersioned<Theme>({
      key: STORAGE_KEYS.theme,
      currentVersion: THEME_SCHEMA_VERSION,
    }).data ??
    getString(STORAGE_KEYS.theme) ??
    readLocalTheme();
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
