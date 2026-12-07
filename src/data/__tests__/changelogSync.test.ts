import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_RELEASES, APP_VERSION } from '../appReleases';

/**
 * Страж `CHANGELOG.md`.
 *
 * CHANGELOG собирается из `APP_RELEASES` (`npm run release:notes -- --changelog`),
 * поэтому единственный риск — забыть пересобрать файл после релиза: тогда
 * история в репозитории и карточка «О приложении» говорят разное. Тест сверяет
 * голову changelog с `APP_VERSION` и наличие каждого релиза.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('CHANGELOG.md', () => {
  const text = readFileSync(resolve(ROOT, 'CHANGELOG.md'), 'utf8');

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
