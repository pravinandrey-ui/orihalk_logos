/**
 * Сравнение версий «semver-lite»: без зависимостей и без сюрпризов.
 *
 * Нужны ровно две операции: «эта версия новее установленной» и «эти версии
 * равны». Полный semver с диапазонами здесь был бы лишним кодом, который никто
 * не проверит. Поддерживаем:
 *  - `1.2.3` и `1.2` (недостающие части — нули);
 *  - префикс `v` (`v0.6.0` — так приходят теги GitHub);
 *  - пре-релизы (`0.6.0-rc.1`): по semver они **старше** `0.6.0`.
 *
 * Мусор (`latest`, пустая строка) считается нулевой версией: «непонятный тег» не
 * должен выглядеть как обновление и предлагать себя установить.
 */
interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  /** Пре-релиз (`rc.1`) или `null` у стабильной версии. */
  prerelease: string | null;
}

const VERSION_RE = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(version: string): ParsedVersion {
  const match = VERSION_RE.exec((version ?? '').trim());
  if (!match) return { major: 0, minor: 0, patch: 0, prerelease: null };
  return {
    major: Number(match[1]),
    minor: Number(match[2] ?? 0),
    patch: Number(match[3] ?? 0),
    prerelease: match[4] ?? null,
  };
}

/** Нормализованная запись версии: `v0.6.0` → `0.6.0`. */
export function normalizeVersion(version: string): string {
  const { major, minor, patch, prerelease } = parseVersion(version);
  return `${major}.${minor}.${patch}${prerelease ? `-${prerelease}` : ''}`;
}

function comparePrerelease(left: string | null, right: string | null): number {
  if (left === right) return 0;
  // Стабильная версия старше любого пре-релиза той же тройки.
  if (left === null) return 1;
  if (right === null) return -1;

  const leftParts = left.split('.');
  const rightParts = right.split('.');
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const a = leftParts[index];
    const b = rightParts[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const aNumber = Number(a);
    const bNumber = Number(b);
    const bothNumeric = Number.isFinite(aNumber) && Number.isFinite(bNumber);
    if (bothNumeric) {
      if (aNumber !== bNumber) return aNumber < bNumber ? -1 : 1;
      continue;
    }
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

/** `-1` — слева старее, `0` — равны, `1` — слева новее. */
export function compareVersions(left: string, right: string): number {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return comparePrerelease(a.prerelease, b.prerelease);
}

/** Строго новее: равна — не обновление. */
export function isNewerVersion(candidate: string, installed: string): boolean {
  return compareVersions(candidate, installed) > 0;
}
