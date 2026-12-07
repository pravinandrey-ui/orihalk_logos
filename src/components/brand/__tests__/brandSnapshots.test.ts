import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBrandSnapshots } from '../snapshots';

/**
 * Снимки знака для OG/PWA не собираются из TS-геометрии на этапе `verify`:
 * растр требует браузера, а `npm run verify` не должен от него зависеть. Но и
 * руками файлы больше не правятся — их пишет `npm run brand:svg` из
 * `components/brand/snapshots.ts`.
 *
 * Поэтому здесь **побайтовое** сравнение: файл обязан совпадать с тем, что
 * собирает код. Раньше проверялась только структура («две ленты, четыре
 * градиента»), и этого не хватило: снимки описывали вариант 1, а приложение
 * рисовало вариант 51 — тест был зелёным, а иконка в OG-превью чужой.
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('снимки знака', () => {
  const snapshots = buildBrandSnapshots();

  it('описывают ровно два файла: логотип и иконку вкладки', () => {
    expect(snapshots.map(snapshot => snapshot.path)).toEqual([
      'src/assets/logo.svg',
      'public/favicon.svg',
    ]);
  });

  for (const snapshot of snapshots) {
    it(`${snapshot.path} совпадает с кодом`, () => {
      const onDisk = readFileSync(resolve(ROOT, snapshot.path), 'utf8');
      // Подсказка в сообщении: расхождение лечится командой, а не правкой файла.
      expect(onDisk, `пересоберите: npm run brand:svg → ${snapshot.path}`).toBe(snapshot.content);
    });
  }

  it('не ссылаются на CSS-переменные: файлы живут вне каскада', () => {
    for (const snapshot of snapshots) {
      expect(snapshot.content).not.toContain('var(');
      expect(snapshot.content).toContain('viewBox="0 0 100 100"');
    }
  });

  it('иконка вкладки стоит на плашке, а логотип прозрачный', () => {
    const [logo, favicon] = snapshots;
    expect(logo.content).not.toContain('<rect');
    expect(favicon.content).toContain('<rect');
  });
});
