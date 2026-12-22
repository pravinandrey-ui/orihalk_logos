import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_STAGE_LABEL, APP_VERSION, CURRENT_RELEASE } from '../appReleases';
import { APP_RELEASES } from '../appReleaseHistory';

/**
 * Страж версии.
 *
 * Версия — данные, а не сборка, поэтому единственный риск — разъехаться в двух
 * местах. Их и осталось ровно два: `APP_VERSION` и `package.json.version` —
 * десктопная оболочка (Tauri) снята, поэтому `tauri.conf.json` и `Cargo.toml`
 * из проверки ушли. Тест сверяет эти две записи, порядок релизов и форму
 * пунктов «что изменилось».
 */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Итерации, которые остались без релиза **до** правила версий (оно появилось на
 * 99-й): 88 и 89 уехали вместе с 0.5.0. Это историческая дыра, а не разрешение
 * на новые — список может только сокращаться.
 */
const HISTORIC_RELEASE_GAPS = [88, 89];

/** Итерация стала обязательной для покрытия — после последней дыры. */
const COVERAGE_FROM = 88;

function parseVersion(version: string): number[] {
  return version.split('.').map(part => Number(part));
}

/** Сегодняшняя дата в ISO по местному календарю — та же форма, что у `date`. */
function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

describe('appReleases', () => {
  it('APP_VERSION совпадает с package.json', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(SRC, '../package.json'), 'utf8')
    ) as { version: string };
    expect(pkg.version).toBe(APP_VERSION);
  });

  it('самый свежий релиз — текущая версия', () => {
    expect(APP_RELEASES[0].version).toBe(APP_VERSION);
    expect(CURRENT_RELEASE).toEqual(APP_RELEASES[0]);
  });

  it('версии уникальны и идут по убыванию', () => {
    const versions = APP_RELEASES.map(release => release.version);
    expect(new Set(versions).size).toBe(versions.length);

    const sorted = [...versions].sort((left, right) => {
      const a = parseVersion(left);
      const b = parseVersion(right);
      for (let index = 0; index < 3; index += 1) {
        if (a[index] !== b[index]) return b[index] - a[index];
      }
      return 0;
    });
    expect(versions).toEqual(sorted);
  });

  it('у релиза 2–5 пунктов и номер итерации', () => {
    for (const release of APP_RELEASES) {
      expect(release.highlights.length, `релиз ${release.version}`).toBeGreaterThanOrEqual(2);
      expect(release.highlights.length, `релиз ${release.version}`).toBeLessThanOrEqual(5);
      expect(release.iteration).toBeGreaterThan(0);
    }
  });

  it('у текущего релиза есть дата выпуска в ISO', () => {
    // Дата честная только у выпущенного релиза: у старой истории её нет, и это
    // нормально. У текущего — обязана быть, иначе «Что нового» врёт о выпуске.
    expect(APP_RELEASES[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Даты прошлых релизов, если указаны, не могут быть позже текущей.
    // Равенство допустимо: две итерации иногда выпускаются в один день.
    for (const release of APP_RELEASES.slice(1)) {
      if (release.date) expect(release.date <= APP_RELEASES[0].date!).toBe(true);
    }
  });

  it('дата релиза не в будущем', () => {
    // Выдуманная дата — та же ложь, что и отсутствие версии: у 0.4.0/0.5.0/0.5.1
    // стояли 06.11/12.11/16.11 при «сегодня 3 ноября». Дата — факт выпуска,
    // поэтому будущих дат в истории быть не может.
    const today = todayIso();
    for (const release of APP_RELEASES) {
      if (!release.date) continue;
      expect(
        release.date <= today,
        `релиз ${release.version}: дата ${release.date} позже сегодняшней ${today}`
      ).toBe(true);
    }
  });

  /**
   * Долг версий закрыт полем покрытия, а не выдуманными номерами: одна итерация
   * не может принадлежать двум релизам, а номера от 88 до последней обязаны быть
   * покрыты без дыр (кроме исторических 88–89). Источник — сам `APP_RELEASES`,
   * отдельного журнала итераций проект не держит.
   */
  it('каждая итерация покрыта релизом, без дублей и дыр', () => {
    const covered = new Map<number, string>();
    for (const release of APP_RELEASES) {
      const numbers = new Set<number>([release.iteration, ...(release.iterations ?? [])]);
      for (const iteration of numbers) {
        const owner = covered.get(iteration);
        expect(
          owner,
          `итерация ${iteration} объявлена и в ${owner}, и в ${release.version}`
        ).toBeUndefined();
        covered.set(iteration, release.version);
      }
    }

    const max = Math.max(...covered.keys());
    const missing: number[] = [];
    for (let iteration = COVERAGE_FROM; iteration <= max; iteration += 1) {
      if (HISTORIC_RELEASE_GAPS.includes(iteration)) continue;
      if (!covered.has(iteration)) missing.push(iteration);
    }

    expect(missing, `итерации без релиза: ${missing.join(', ')}`).toEqual([]);
  });

  it('история не короче шести релизов, стадия названа', () => {
    // Не точная длина: иначе каждый релиз ломает страж, который проверяет не это.
    expect(APP_RELEASES.length).toBeGreaterThanOrEqual(6);
    expect(APP_STAGE_LABEL.length).toBeGreaterThan(0);
  });
});
