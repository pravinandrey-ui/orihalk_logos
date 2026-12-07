#!/usr/bin/env node
/**
 * Страж «книжных» числовых диапазонов в промптах.
 *
 * Объём главы — единственная величина, которая обязана приходить из
 * `src/utils/chapterVolume.ts` (или плейсхолдеров `{{chapterWords}}` /
 * `{{chapterWordMin}}` / `{{chapterWordMax}}`). Если вписать диапазон руками,
 * книга с объёмом 500–1500 слов получает промпт «2500–5000 слов» — именно так
 * расходились цифры в API-пути и во внешнем чате.
 *
 * Проверяются каталог промптов (`src/agents/prompts/**\/*.ts`, файл на агента) и
 * компоненты (`src/components/**`): подписи интерфейса не должны нести
 * собственных «книжных» цифр.
 *
 * Разрешены объёмы уровня агента — это его собственная специфика, а не объём
 * главы (план главы 250–450 слов, пункт отзыва 40–80 слов, короткий ответ 15–30).
 * Они перечислены в `AGENT_LEVEL_RANGES`.
 *
 * Использование:
 *   npm run lint:prompts
 *   node scripts/check-prompt-literals.mjs --list
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PROMPTS_FILE = resolve(ROOT, 'src/agents/prompts.ts');
/** После разбиения промптов на каталог проверяем его файлы, а не один модуль. */
const PROMPTS_DIR = resolve(ROOT, 'src/agents/prompts');
const COMPONENTS_DIR = resolve(ROOT, 'src/components');

/** Объёмы уровня агента: их сравнивать с книгой нельзя, они остаются литералами. */
const AGENT_LEVEL_RANGES = [
  [250, 450],
  [40, 80],
  [15, 30],
];

/** «2500–5000 слов», «500–1499 сл.», «800-1600 слов». */
const WORD_RANGE = /(\d{2,5})\s*[–—-]\s*(\d{2,5})\s*сл(?:ов|\.)/gi;

/** Файлы, которые проверяем: сами промпты (файл или каталог) и весь UI. */
const PROMPT_SOURCES = existsSync(PROMPTS_DIR)
  ? collect(PROMPTS_DIR, source => /\.ts$/.test(source))
  : [PROMPTS_FILE];
const FILES = [...PROMPT_SOURCES, ...collect(COMPONENTS_DIR, source => /\.(ts|tsx)$/.test(source))];

function collect(dir, accept) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const info = statSync(full);
    if (info.isDirectory()) {
      out.push(...collect(full, accept));
    } else if (accept(entry)) {
      out.push(full);
    }
  }
  return out;
}

/** Строчные и блочные комментарии заменяем пробелами: пояснять запрет можно. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/[^\n]*/g, '$1');
}

function isAgentLevelRange(min, max) {
  return AGENT_LEVEL_RANGES.some(([a, b]) => (a === min && b === max) || (b === min && a === max));
}

const problems = [];

for (const file of FILES) {
  const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
  lines.forEach((line, index) => {
    const re = new RegExp(WORD_RANGE.source, WORD_RANGE.flags);
    let match;
    while ((match = re.exec(line)) !== null) {
      const min = Number(match[1]);
      const max = Number(match[2]);
      if (isAgentLevelRange(min, max)) continue;
      problems.push({
        file: relative(ROOT, file),
        line: index + 1,
        fragment: match[0].trim(),
      });
    }
  });
}

if (process.argv.includes('--list')) {
  console.log(FILES.map(file => relative(ROOT, file)).join('\n'));
  process.exit(0);
}

if (problems.length > 0) {
  console.error('Найдены «книжные» объёмы, вписанные в промпт или интерфейс:\n');
  for (const item of problems) {
    console.error(`  ${item.file}:${item.line} — ${item.fragment}`);
  }
  console.error(
    '\nОбъём главы берётся только из src/utils/chapterVolume.ts. В тексте промпта\n' +
      'используйте {{chapterWords}} / {{chapterWordMin}} / {{chapterWordMax}} /\n' +
      '{{chapterCount}} — раннер подставит цифры из настроек книги.\n' +
      'Объёмы уровня агента (250–450, 40–80, 15–30) разрешены и перечислены в\n' +
      'AGENT_LEVEL_RANGES внутри scripts/check-prompt-literals.mjs.'
  );
  process.exit(1);
}

console.log(`lint:prompts — нарушений нет (проверено файлов: ${FILES.length}).`);
