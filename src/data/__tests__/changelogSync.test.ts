import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_VERSION } from '../appReleases';
import { APP_RELEASES } from '../appReleaseHistory';

/**
 * Страж `CHANGELOG.md`.
 *
 * CHANGELOG собирается из `APP_RELEASES` (`pnpm run release:notes -- --changelog`),
 * но в публичный репозиторий не входит (`.gitignore`): история версий живёт в
 * `src/data/appReleases.ts`, GitHub Releases и карточке «О приложении». Локально
 * файл есть — тест сверяет его голову с `APP_VERSION`; в чистом клоне тест
 * пропускается, потому что проверять нечего.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const CHANGELOG_PATH = resolve(ROOT, 'CHANGELOG.md');
const hasChangelog = existsSync(CHANGELOG_PATH);

describe.skipIf(!hasChangelog)('CHANGELOG.md', () => {
  const text = hasChangelog ? readFileSync(CHANGELOG_PATH, 'utf8') : '';

  it('голова совпадает с текущей версией', () => {
    const head = text.match(/^## (\d+\.\d+\.\d+)/m)?.[1];
    expect(head).toBe(APP_VERSION);
  });

  it('в истории есть каждая версия из APP_RELEASES', () => {
    for (const release of APP_RELEASES) {
      expect(text.includes(`## ${release.version}`), `нет раздела ${release.version}`).toBe(true);
    }
  });

  it('пункты «что нового» перенесены из данных, а не переписаны', () => {
    // Первый пункт текущего релиза обязан встречаться в changelog дословно:
    // иначе историю правят в двух местах и она расходится с интерфейсом.
    const head = APP_RELEASES[0];
    expect(text.includes(head.highlights[0])).toBe(true);
  });
});
