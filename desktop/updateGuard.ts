/**
 * Проверки обновлений без Electron: чистые функции, чтобы их можно было
 * протестировать без запуска окна.
 *
 * Официальный источник — единственный: `pravinandrey-ui/orihalk_logos`.
 * Никакой URL из ответа GitHub не принимается, если он не указывает на этот
 * репозиторий.
 */
export const OFFICIAL_OWNER = 'pravinandrey-ui';
export const OFFICIAL_REPO = 'orihalk_logos';
export const REPOSITORY_URL = `https://github.com/${OFFICIAL_OWNER}/${OFFICIAL_REPO}`;
export const RELEASES_URL = `${REPOSITORY_URL}/releases`;
export const UPDATE_API = `https://api.github.com/repos/${OFFICIAL_OWNER}/${OFFICIAL_REPO}/releases/latest`;

export function isOfficialReleaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      url.pathname.startsWith(`/${OFFICIAL_OWNER}/${OFFICIAL_REPO}/releases/download/`)
    );
  } catch {
    return false;
  }
}

export function isOfficialReleasePage(raw: string, tag: string): boolean {
  return raw === `${RELEASES_URL}/tag/${tag}` && raw.startsWith(`${RELEASES_URL}/tag/`);
}

export function versionParts(version: string): number[] {
  return version
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map(part => Number.parseInt(part, 10) || 0);
}

export function isNewer(latest: string, current: string): boolean {
  const a = versionParts(latest);
  const b = versionParts(current);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] > b[index]) return true;
    if (a[index] < b[index]) return false;
  }
  return false;
}
