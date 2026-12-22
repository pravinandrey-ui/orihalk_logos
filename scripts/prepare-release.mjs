#!/usr/bin/env node
/**
 * Подготовка релиза: `package.json.version` + `CHANGELOG.md`.
 *
 * Версия приложения живёт в двух местах и обязана совпадать: `APP_VERSION` в
 * `src/data/appReleases.ts` (её видит интерфейс) и `package.json.version` (её
 * видят pnpm и CI). Больше мест нет: десктопная оболочка (Tauri) снята, поэтому
 * `tauri.conf.json` и `Cargo.toml` из этого списка ушли. Страж
 * `data/__tests__/appReleases.test.ts` ловит расхождение, а этот скрипт делает
 * его невозможным по небрежности: сначала релиз описывается в `APP_RELEASES`,
 * потом версия подтягивается сюда.
 *
 * Использование:
 *   node scripts/prepare-release.mjs 0.6.0
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, changelogMarkdown, readReleases } from './lib/releases.mjs';

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('Укажите версию в форме X.Y.Z: node scripts/prepare-release.mjs 0.6.0');
  process.exit(1);
}

const releases = readReleases();
const head = releases[0];
if (!head) {
  console.error('APP_RELEASES пуст: опишите релиз в src/data/appReleaseHistory.ts.');
  process.exit(1);
}
if (head.version !== version) {
  console.error(
    `Голова APP_RELEASES — ${head.version}, а готовим ${version}. ` +
      'Сначала опишите релиз в src/data/appReleaseHistory.ts (версия, итерация, дата, пункты).'
  );
  process.exit(1);
}
if (!head.date) {
  console.error(`У релиза ${version} нет даты: у выпускаемого релиза она обязательна.`);
  process.exit(1);
}

const packagePath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
pkg.version = version;
writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

writeFileSync(path.join(ROOT, 'CHANGELOG.md'), changelogMarkdown(releases), 'utf8');

console.log(`Версия ${version} подготовлена: package.json и CHANGELOG.md обновлены.`);
console.log('Дальше: pnpm run verify, коммит и тег `v' + version + '`.');
