import { getString, readVersioned, writeVersioned } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Режим интерфейса: «Простой» / «Экспертный».
 *
 * Это **свойство устройства**, а не данные книги: режим не пишется в книгу и не
 * едет в бэкап (как плотность в `utils/uiDensity.ts`). Второй правды быть не
 * должно: компоненты читают `useUiMode()`, CSS/тесты опираются на
 * `html[data-mode]`, а значение хранится в одном ключе `uiMode`.
 *
 * Простой режим убирает тонкости (Промпт-мастерскую, свои агенты, температуру,
 * сырой JSON прогона, стоимость API), оставляя редактор, дерево глав, контекст,
 * чипсы этапов, главную кнопку и Библию мира. Что именно скрыто — один реестр
 * (`expertOnly` у вкладок + обёртка `ExpertOnly`), а не десяток условий по
 * компонентам.
 */

export type UiMode = 'simple' | 'expert';

/** Атрибут на `<html>`, по которому включается простой режим. */
export const UI_MODE_ATTR = 'data-mode';

/** Версия записи режима в хранилище. */
const UI_MODE_SCHEMA_VERSION = 1;

/** По умолчанию — простой режим: новая книга не должна начинаться с мастерской. */
export const DEFAULT_UI_MODE: UiMode = 'simple';

export function isUiMode(value: unknown): value is UiMode {
  return value === 'simple' || value === 'expert';
}

/**
 * Единственный словарь названий режима.
 *
 * `full` — подпись строки («Простой режим»), `short` — сегмент переключателя
 * («Простой»). Новых мест с названием режима не заводим: меню профиля,
 * «Настройки → Интерфейс» и любые будущие подписи читают отсюда, иначе один
 * режим начнёт называться по-разному в двух меню.
 */
const UI_MODE_LABELS: Record<UiMode, { full: string; short: string }> = {
  simple: { full: 'Простой режим', short: 'Простой' },
  expert: { full: 'Экспертный режим', short: 'Экспертный' },
};

/** Подпись режима интерфейса: текущего (`full`) или сегмента (`short`). */
export function modeLabel(mode: UiMode, variant: 'full' | 'short' = 'full'): string {
  return UI_MODE_LABELS[mode][variant];
}

/** Режим из хранилища (через активный слой чтения). По умолчанию `simple`. */
export function readStoredUiMode(): UiMode {
  const stored =
    readVersioned<UiMode>({
      key: STORAGE_KEYS.uiMode,
      currentVersion: UI_MODE_SCHEMA_VERSION,
    }).data ?? getString(STORAGE_KEYS.uiMode);
  return isUiMode(stored) ? stored : DEFAULT_UI_MODE;
}

/** Запомнить режим на устройстве. */
export function writeUiMode(mode: UiMode): void {
  writeVersioned(STORAGE_KEYS.uiMode, UI_MODE_SCHEMA_VERSION, mode);
}

/** Режим на момент старта. */
export function resolveInitialMode(): UiMode {
  return readStoredUiMode();
}

/**
 * Применяет режим к документу. Запись идемпотентна: хук вызывается из
 * нескольких компонентов, повторная запись того же значения — лишняя работа.
 */
export function applyUiMode(mode: UiMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root.getAttribute(UI_MODE_ATTR) === mode) return;
  root.setAttribute(UI_MODE_ATTR, mode);
}

/** Режим **до** первого рендера, рядом с `applyBootDensity()`. */
export function applyBootUiMode(): void {
  applyUiMode(resolveInitialMode());
}
