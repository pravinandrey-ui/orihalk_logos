import type { Page } from '@playwright/test';
import { STORAGE_KEYS } from '../../src/utils/storageKeys';
import { registerStorageCleanup } from './storage';

/**
 * Предпочтения редактора в e2e.
 *
 * Режим показа текста и свёрнутость рейла `#` — «настройки устройства» в
 * localStorage (`STORAGE_KEYS.editorPrefs`). Тест, которому нужен конкретный
 * режим, задаёт его до загрузки приложения: переключать настройки руками в
 * каждом спеке — лишние шаги, а поведение проверяется то же.
 */

export interface EditorPrefsFixture {
  mode?: 'rich' | 'markup';
  railCollapsed?: boolean;
}

/** Кладёт настройки редактора в localStorage до загрузки приложения. */
export async function seedEditorPrefs(page: Page, prefs: EditorPrefsFixture): Promise<void> {
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.editorPrefs] });

  await page.addInitScript(
    ([key, json]) => {
      window.localStorage.setItem(key as string, json as string);
    },
    [STORAGE_KEYS.editorPrefs, JSON.stringify(prefs)] as [string, string]
  );
}
