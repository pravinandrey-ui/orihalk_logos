import { z } from 'zod';
import { BRAND } from '../brand';
import { isNewerVersion } from './compareVersions';
import type { UpdateCheckResult } from './types';

/**
 * Проверка последнего релиза через GitHub Releases API (веб-канал).
 *
 * Правила, без которых фоновая проверка становится источником сюрпризов:
 *  - **никогда не бросает**: сбой сети, таймаут, лимит и битый JSON — это
 *    размеченный результат, а не исключение (карточка показывает его инлайном);
 *  - `404` — это «релизов ещё нет», а не ошибка: свежий репозиторий не должен
 *    краснеть при первом запуске;
 *  - таймаут 8 секунд: проверка идёт фоном и не имеет права висеть;
 *  - никакого `console.error` — след сбоя оставляет вызывающий через `reportError`.
 *
 * Лимит неавторизованных запросов — 60/ч на IP, а проверка идёт раз в сутки,
 * поэтому ключ не нужен.
 */

/**
 * Путь репозитория (`owner/repo`) выводится из `BRAND.links.repository`.
 *
 * Второго литерала здесь нет намеренно: `fallback` на `pravinandrey-ui/orihalk_logos`
 * молча продолжал бы ходить на старый адрес после переезда, и карточка
 * обновлений врала бы «актуально» на публичном репозитории. Адрес один —
 * `src/utils/brand.ts`, а `utils/__tests__/repoLinks.test.ts` сверяет его с
 * `package.json`, `NOTICE`, `SECURITY.md` и endpoint'ом updater'а.
 */
const REPO_PATH = new URL(BRAND.links.repository).pathname.replace(/^\//, '');

/** Адрес последнего релиза: один на весь модуль (тесты подменяют `fetch`). */
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${REPO_PATH}/releases/latest`;

/**
 * Адрес страницы релиза строим сами из официального репозитория и тега.
 * `html_url` из ответа API не используется: подменённый ответ не должен вести
 * пользователя на чужой сайт. Тег дополнительно проверяем строгим шаблоном —
 * `../../` и `//evil.test` не должны стать частью пути.
 */
const TAG_RE = /^v?\d+(?:\.\d+){1,2}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const TAG_PREFIX = `${BRAND.links.releases}/tag/`;

export function releasePageUrl(tag: string): string | null {
  const trimmed = (tag || '').trim();
  if (!TAG_RE.test(trimmed)) return null;
  const url = `${TAG_PREFIX}${encodeURIComponent(trimmed)}`;
  try {
    const parsed = new URL(url);
    const repository = new URL(BRAND.links.repository);
    if (parsed.origin !== repository.origin) return null;
    if (!parsed.pathname.startsWith(`/${REPO_PATH}/releases/tag/`)) return null;
  } catch {
    return null;
  }
  return url;
}

/** Тело релиза: версия, заметки и дата. `html_url` намеренно не читаем. */
const ReleaseSchema = z.object({
  tag_name: z.string().min(1),
  body: z.string().nullish(),
  published_at: z.string().min(1).nullish(),
});

/** Заметки релиза как текст: GitHub отдаёт markdown, пустой — не показываем. */
function normalizeNotes(body: string | null | undefined): string {
  return (body ?? '').trim();
}

interface FetchLatestReleaseOptions {
  /** Своя реализация `fetch` (тесты) — по умолчанию глобальная. */
  fetchImpl?: typeof fetch;
  /** Таймаут ожидания ответа. */
  timeoutMs?: number;
}

/**
 * Запрашивает последний релиз и решает, новее ли он установленной версии.
 *
 * @param installed установленная версия (`APP_VERSION`).
 * @returns `current` (последний релиз не новее), `available` (есть новая
 * версия) или `error` с кодом причины.
 */
export async function fetchLatestRelease(
  installed: string,
  options: FetchLatestReleaseOptions = {}
): Promise<UpdateCheckResult> {
  const { fetchImpl = globalThis.fetch, timeoutMs = 8_000 } = options;
  if (typeof fetchImpl !== 'function') return { kind: 'error', code: 'network' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(LATEST_RELEASE_URL, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });

    // Релизов ещё нет — это нормальное состояние нового репозитория.
    if (response.status === 404 || response.status === 204) return { kind: 'current', info: null };
    if (response.status === 403 || response.status === 429) return { kind: 'error', code: 'rate-limit' };
    if (!response.ok) return { kind: 'error', code: 'failed' };

    // Битый JSON — не сетевой сбой: ответ дошёл, но разобрать его нельзя.
    // Отдельный `try` нужен, иначе `SyntaxError` уходил бы в общий `catch` и
    // помечал живую сеть как «нет связи» (`docs/ERRORS.md`: `parse` ≠ `network`).
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { kind: 'error', code: 'failed' };
    }
    const parsed = ReleaseSchema.safeParse(payload);
    if (!parsed.success) return { kind: 'error', code: 'failed' };

    const release = parsed.data;
    const url = releasePageUrl(release.tag_name);
    if (!url) return { kind: 'error', code: 'failed' };
    const version = release.tag_name.replace(/^v/i, '');
    if (!isNewerVersion(version, installed)) return { kind: 'current', info: null };

    return {
      kind: 'available',
      info: {
        version,
        notes: normalizeNotes(release.body),
        publishedAt: release.published_at ?? null,
        url,
        channel: 'web',
      },
    };
  } catch {
    // Таймаут и обрыв сети неразличимы для читателя; оба — «нет сети».
    return { kind: 'error', code: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

/** Адрес страницы релизов — кнопка «Скачать с GitHub» работает всегда. */
export function releasesPageUrl(): string {
  return BRAND.links.releases;
}
