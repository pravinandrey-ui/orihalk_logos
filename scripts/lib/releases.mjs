#!/usr/bin/env node
/**
 * Чтение истории релизов из `src/data/appReleaseHistory.ts`.
 *
 * Источник правды один — `APP_RELEASES` в коде приложения: версия, итерация,
 * дата и пункты «что нового» уже живут там и уже проверяются тестом. Скриптам
 * релиза нужен тот же список, но без сборки TypeScript: здесь он разбирается
 * маленьким сканером (сбалансированные скобки + поля), а не второй копией
 * данных в JSON — иначе CHANGELOG и карточка «О приложении» разъедутся.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const RELEASES_SOURCE = 'src/data/appReleaseHistory.ts';
export const VERSION_SOURCE = 'src/data/appReleases.ts';

/** Значение `export const APP_VERSION = '…'`. */
export function readAppVersion() {
  const source = readFileSync(path.join(ROOT, VERSION_SOURCE), 'utf8');
  const match = source.match(/export const APP_VERSION\s*=\s*'([^']+)'/);
  if (!match) throw new Error(`${VERSION_SOURCE}: не найден APP_VERSION`);
  return match[1];
}

/** Тела объектов релизов: сканер по сбалансированным фигурным скобкам. */
function releaseObjects(source) {
  // Границу берём по знаку `=` у объявления, а не по первой `[` после имени:
  // у `APP_RELEASES: AppRelease[] = [` первая скобка — часть **типа**, и сканер
  // останавливался на её закрытии (пустой CHANGELOG вместо истории).
  const declaration = source.match(/export const APP_RELEASES[^=]*=\s*\[/);
  if (!declaration) throw new Error(`${RELEASES_SOURCE}: не найден APP_RELEASES`);
  const arrayStart = declaration.index + declaration[0].length - 1;
  const bodies = [];
  let depth = 0;
  let bodyStart = null;
  for (let index = arrayStart + 1; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') {
      depth += 1;
      if (depth === 1) bodyStart = index + 1;
      continue;
    }
    if (char === '}') {
      depth -= 1;
      if (depth === 0 && bodyStart !== null) {
        bodies.push(source.slice(bodyStart, index));
        bodyStart = null;
      }
      continue;
    }
    if (char === ']' && depth === 0) break;
  }
  return bodies;
}

/** Пункты «что нового»: строки в массиве `highlights`. */
function parseHighlights(body) {
  const match = body.match(/highlights:\s*\[([\s\S]*?)\]/);
  if (!match) return [];
  return [...match[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(item =>
    item[1].replace(/\\'/g, "'")
  );
}

/** Полный список релизов, свежий первым. */
export function readReleases() {
  const source = readFileSync(path.join(ROOT, RELEASES_SOURCE), 'utf8');
  return releaseObjects(source).map(body => {
    const version = body.match(/version:\s*'([^']+)'/)?.[1] ?? '';
    const iteration = Number(body.match(/iteration:\s*(\d+)/)?.[1] ?? 0);
    const date = body.match(/date:\s*'([^']+)'/)?.[1] ?? null;
    return { version, iteration, date, highlights: parseHighlights(body) };
  });
}

/** Тело релиза в markdown — для GitHub Release и `CHANGELOG.md`. */
export function releaseMarkdown(release) {
  const title = release.date ? `## ${release.version} — ${release.date}` : `## ${release.version}`;
  const lines = release.highlights.map(item => `- ${item}`);
  return [title, '', ...lines].join('\n');
}

/** Полный `CHANGELOG.md`: шапка + все релизы. */
export function changelogMarkdown(releases) {
  return [
    '# История версий «Орихалк Логос»',
    '',
    'Собрано из `src/data/appReleaseHistory.ts` — единственного источника правды. Руками не',
    'правится: `pnpm run release:notes -- --changelog`.',
    '',
    ...releases.map(release => `${releaseMarkdown(release)}\n`),
  ].join('\n');
}
