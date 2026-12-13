import { getString, readVersioned, writeVersioned } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Единственный источник «телефон / полный интерфейс».
 *
 * Плотность — не тема: тема отвечает за цвета и живёт в `useThemeStore`, а
 * плотность отвечает за **раскладку** и читается до первого рендера
 * (`applyBootDensity` в `boot.ts`). Иначе на телефоне кадр-два видна десктопная
 * раскладка и шапка «прыгает» на две строки.
 *
 * Второй правды быть не должно: `matchMedia` спрашивают только `readCompactMatches`
 * и хук `useUiDensity`, а компоненты — `useUiDensity()`; в CSS переключает
 * `html[data-density="compact"]`, в разметке — вариант `phone:` (объявлен в
 * `src/globals.css` через `@custom-variant`). Страж — `utils/__tests__/uiDensity.test.ts`.
 */

/** Плотность, которая реально применена к документу. */
export type UiDensity = 'full' | 'compact';

/** Предпочтение пользователя: `auto` следует ширине экрана. */
export type DensityPreference = 'auto' | 'full' | 'compact';

/** Граница телефона — `md` в Tailwind (768px). Всё, что уже, — компакт. */
export const COMPACT_MEDIA_QUERY = '(max-width: 767px)';

/** Атрибут на `<html>`, по которому включается мобильный CSS-слой. */
export const DENSITY_ATTR = 'data-density';

/** Версия записи предпочтения в хранилище. */
const DENSITY_SCHEMA_VERSION = 1;

function isDensityPreference(value: unknown): value is DensityPreference {
  return value === 'auto' || value === 'full' || value === 'compact';
}

/**
 * Плотность по предпочтению и ширине экрана.
 *
 * `auto` — телефон определяется media query; явный выбор пользователя сильнее
 * ширины: на большом экране можно включить компактную раскладку, и наоборот.
 */
export function resolveDensity(
  preference: DensityPreference,
  compactMatches: boolean
): UiDensity {
  if (preference === 'compact') return 'compact';
  if (preference === 'full') return 'full';
  return compactMatches ? 'compact' : 'full';
}

/** Предпочтение из хранилища (через активный слой чтения). По умолчанию `auto`. */
export function readStoredDensity(): DensityPreference {
  const stored =
    readVersioned<DensityPreference>({
      key: STORAGE_KEYS.uiDensity,
      currentVersion: DENSITY_SCHEMA_VERSION,
    }).data ?? getString(STORAGE_KEYS.uiDensity);
  return isDensityPreference(stored) ? stored : 'auto';
}

/** Запомнить предпочтение плотности на устройстве. */
export function writeDensityPreference(preference: DensityPreference): void {
  writeVersioned(STORAGE_KEYS.uiDensity, DENSITY_SCHEMA_VERSION, preference);
}

/** Совпадает ли media query телефона. Недоступный `matchMedia` — «не телефон». */
export function readCompactMatches(): boolean {
  try {
    return window.matchMedia(COMPACT_MEDIA_QUERY).matches;
  } catch {
    return false;
  }
}

/** Плотность на момент старта: предпочтение пользователя + ширина экрана. */
function resolveInitialDensity(): UiDensity {
  return resolveDensity(readStoredDensity(), readCompactMatches());
}

/**
 * Применяет плотность к документу. Запись идемпотентна: хук вызывается из
 * нескольких компонентов, и повторная запись того же значения — лишняя работа.
 */
export function applyUiDensity(density: UiDensity): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root.getAttribute(DENSITY_ATTR) === density) return;
  root.setAttribute(DENSITY_ATTR, density);
}

/**
 * Плотность **до** первого рендера, рядом с `applyBootTheme()`: раскладка
 * выбирается вместе с темой, поэтому телефон не мигает десктопной шапкой.
 */
export function applyBootDensity(): void {
  applyUiDensity(resolveInitialDensity());
}
