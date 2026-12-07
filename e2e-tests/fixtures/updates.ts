import type { Page } from '@playwright/test';
import { BRAND } from '../../src/utils/brand';
import { STORAGE_KEYS } from '../../src/utils/storageKeys';
import { registerStorageCleanup } from './storage';

/**
 * Обновления в e2e: сеть — только заглушкой, настройки — сидом.
 *
 * Прогон не имеет права ходить в `api.github.com`: во-первых, это чужой лимит
 * запросов и нестабильность, во-вторых, тест начинает зависеть от того, какой
 * релиз сейчас последний. Поэтому ответ заглушки задаёт сам тест, а карточка
 * «Обновления» проверяется как обычный UI.
 *
 * Настройки обновления (`STORAGE_KEYS.updates`) сидятся в localStorage до
 * загрузки приложения: boot переносит записи в IndexedDB и гидрирует кэш, из
 * которого стор читает состояние.
 */

export interface ReleaseMock {
  /** Версия без `v` (тег собирается здесь же). */
  version: string;
  notes?: string;
  publishedAt?: string;
}

/** Собирает тело GitHub-релиза в том виде, в каком его разбирает приложение. */
function releaseBody({ version, notes = '', publishedAt = '2026-11-20T09:00:00Z' }: ReleaseMock) {
  return {
    tag_name: `v${version}`,
    name: `v${version}`,
    body: notes,
    // Адрес страницы релиза — из `BRAND`: фикстура не второй источник адреса.
    html_url: `${BRAND.links.releases}/tag/v${version}`,
    published_at: publishedAt,
  };
}

/** Отвечает на проверку обновления конкретным релизом. */
export async function mockLatestRelease(page: Page, release: ReleaseMock): Promise<void> {
  await page.route('**/api.github.com/**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(releaseBody(release)) })
  );
}

/** Отвечает ошибкой: карточка обязана показать инлайн-текст, а не тост. */
export async function mockReleaseError(page: Page, status = 500): Promise<void> {
  await page.route('**/api.github.com/**', route =>
    route.fulfill({ status, contentType: 'application/json', body: '{"message":"boom"}' })
  );
}

/** Релизов ещё нет: `404` — это «актуально», а не ошибка. */
export async function mockNoReleases(page: Page): Promise<void> {
  await page.route('**/api.github.com/**', route =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Not Found"}' })
  );
}

export interface UpdatePrefsFixture {
  autoCheck?: boolean;
  lastCheckAt?: number | null;
  skippedVersion?: string | null;
  installed?: boolean;
}

/** Кладёт настройки обновления в localStorage до загрузки приложения. */
export async function seedUpdatePrefs(page: Page, prefs: UpdatePrefsFixture): Promise<void> {
  registerStorageCleanup({ localKeys: [STORAGE_KEYS.updates] });
  await page.addInitScript(
    ([key, value]) => {
      window.localStorage.setItem(key as string, value as string);
    },
    [STORAGE_KEYS.updates, JSON.stringify(prefs)] as [string, string]
  );
}
