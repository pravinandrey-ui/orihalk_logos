#!/usr/bin/env node
/**
 * Перегенерация баз отпечатков промптов — по одной на набор.
 *
 * Запускать **после** осознанной правки текста промптов и бампа версии:
 * `DEFAULT_PROMPTS_VERSION` в `src/agents/prompts/version.ts` для базового набора
 * либо `PROMPT_SET_VERSIONS[setId]` в `src/agents/prompts/sets/version.ts` для
 * сборника и жанровых наборов:
 *
 *   npm run prompts:hash
 *
 * Скрипт удаляет `promptFingerprint.baseline.json` и все
 * `promptSetFingerprint.<setId>.json`, затем прогоняет оба стража
 * (`promptVersion.test.ts`, `promptSetVersion.test.ts`) — они фиксируют новые
 * отпечатки. Без этого шага `npm run verify` останется красным, поэтому правка
 * промпта не может «проехать» без бампа версии.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TESTS_DIR = resolve(ROOT, 'src/agents/__tests__');
const BASELINE = join(TESTS_DIR, 'promptFingerprint.baseline.json');
const SET_FINGERPRINT = /^promptSetFingerprint\..+\.json$/;

if (existsSync(BASELINE)) rmSync(BASELINE);

// Отпечатки наборов удаляются тоже: иначе правка жанрового набора без бампа его
// версии осталась бы незамеченной, а новая версия не пересчитала бы базу.
const setFiles = existsSync(TESTS_DIR)
  ? readdirSync(TESTS_DIR).filter(name => SET_FINGERPRINT.test(name))
  : [];
for (const name of setFiles) unlinkSync(join(TESTS_DIR, name));

const result = spawnSync(
  'npx',
  [
    'vitest',
    'run',
    'src/agents/__tests__/promptVersion.test.ts',
    'src/agents/__tests__/promptSetVersion.test.ts',
  ],
  { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' }
);

if (result.status !== 0) {
  console.error('\nСтраж версий промптов не пройден: базы не обновились.');
  process.exit(result.status ?? 1);
}

console.log(
  `\nБазы отпечатков обновлены: promptFingerprint.baseline.json и ${setFiles.length} ` +
    'promptSetFingerprint.<setId>.json.'
);
