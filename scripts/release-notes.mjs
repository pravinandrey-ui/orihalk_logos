#!/usr/bin/env node
/**
 * Заметки релиза и `CHANGELOG.md` из `APP_RELEASES`.
 *
 * Один источник правды: карточка «О приложении», GitHub Release и CHANGELOG
 * говорят одно и то же, потому что собираются из `src/data/appReleases.ts`.
 *
 * Использование:
 *   node scripts/release-notes.mjs              # тело текущего релиза (для GitHub)
 *   node scripts/release-notes.mjs -- 0.5.1     # тело конкретной версии
 *   node scripts/release-notes.mjs --changelog  # перезаписать CHANGELOG.md
 *   node scripts/release-notes.mjs --check      # сверить голову CHANGELOG с версией
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  ROOT,
  changelogMarkdown,
  readAppVersion,
  readReleases,
  releaseMarkdown,
} from './lib/releases.mjs';

const args = process.argv.slice(2);
const CHANGELOG = path.join(ROOT, 'CHANGELOG.md');
const releases = readReleases();
const version = readAppVersion();

if (args.includes('--changelog')) {
  writeFileSync(CHANGELOG, changelogMarkdown(releases), 'utf8');
  console.log(`CHANGELOG.md обновлён: ${releases.length} релиз(ов), голова — ${version}.`);
  process.exit(0);
}

if (args.includes('--check')) {
  let head = null;
  try {
    const text = readFileSync(CHANGELOG, 'utf8');
    head = text.match(/^## (\d+\.\d+\.\d+)/m)?.[1] ?? null;
  } catch {
    head = null;
  }
  if (head !== version) {
    console.error(
      `CHANGELOG.md рассинхронизирован: голова ${head ?? '—'}, APP_VERSION ${version}. ` +
        'Запустите `pnpm run release:notes -- --changelog`.'
    );
    process.exit(1);
  }
  console.log(`CHANGELOG.md согласован: голова ${head}.`);
  process.exit(0);
}

// Версия из аргументов (`-- 0.5.1`) или текущая.
const requested = args.find(arg => /^\d+\.\d+\.\d+$/.test(arg)) ?? version;
const release = releases.find(item => item.version === requested);
if (!release) {
  console.error(`Релиз ${requested} не найден в src/data/appReleaseHistory.ts.`);
  process.exit(1);
}

console.log(releaseMarkdown(release));
