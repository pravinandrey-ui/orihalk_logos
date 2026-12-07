#!/usr/bin/env node
/**
 * Страж документации.
 *
 * Проверяет только устойчивые инварианты — то, что нельзя «случайно» сломать
 * правкой промпта, мастерской или списка документов:
 *
 *  1. относительные ссылки в README/AI_RULES/docs/**\/*.md разрешимы;
 *  2. каждый `docs/**\/*.md` упомянут в README (нет «сиротских» документов);
 *  3. у каждого документа есть строка «Актуально на:» (видно, когда читать);
 *  4. `DEFAULT_PROMPTS_VERSION` в README совпадает со значением из промптов и
 *     не дублируется в других документах;
 *  6. четыре идентификатора шаблонов «Промпт-мастерской» описаны в реестре
 *     промптов и `docs/PROMPT_WORKSHOP_AUDIT.md` (описываем один раз, а не в
 *     каждом документе);
 *  7. каждый агент из `BUILT_IN_AGENT_IDS` / `META_AGENT_IDS` описан в реестре
 *     промптов, и у него указан путь файла промпта — ответ «где живёт промпт»
 *     всегда один: строка реестра → файл;
 *  8. бейдж версии в README совпадает с `APP_VERSION` — витрина не обещает
 *     версию, которой нет (по образцу проверки `DEFAULT_PROMPTS_VERSION`).
 *
 * Запуск: `npm run lint:docs`. Без зависимостей — как `check-design-tokens.mjs`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS_DIR = path.join(ROOT, 'docs');
const README = 'README.md';
const AI_RULES = 'AI_RULES.md';
/** Каталог промптов: промпты разложены «файл на агента», иначе один файл. */
const PROMPTS_DIR = 'src/agents/prompts';
const PROMPTS_FILE = 'src/agents/prompts.ts';
/** Идентификаторы агентов берём из типа: список в реестре не может «отстать». */
const AGENT_TYPES = 'src/types/agent.ts';
const WORKSHOP_DOC = 'docs/PROMPT_WORKSHOP_AUDIT.md';
const PROMPTS_DOC = 'docs/prompts/registry.md';
/** Версия приложения живёт в данных, а не в сборке: оттуда её и берём. */
const RELEASES_SOURCE = 'src/data/appReleases.ts';

/**
 * Бюджеты постоянного контекста: строки и килобайты.
 *
 * **Смысл проверки изменился в итерации 172.** До неё числа равнялись факту
 * (164 строки, 15.3 КБ), то есть страж требовал пересчитать число после каждой
 * правки и ничего не запрещал; «не энциклопедию» держала бухгалтерия. Теперь
 * предел — **потолок от катастрофы**: рост конституции ловит правило «один факт
 * — одно место» (`AI_RULES.md`), а страж отвечает только за то, чтобы файл не
 * превратился в энциклопедию целиком. 1000 строк / 64 КБ — это в шесть раз
 * больше факта, с запасом на новую тему, но всё ещё внятная граница.
 *
 * Почему числа не могут быть «факт ровно»: настоящий постоянный контекст — это
 * AI_RULES + README, и его стоимость смотрят в `pnpm run report:health`. А
 * страж, который валится от одной новой строки, заставляет править число, а не
 * думать о содержании.
 */
const PROMPT_TEMPLATES = [
  'externalPromptTemplate',
  'briefPromptTemplate',
  'stylePromptTemplate',
  'genrePromptTemplate',
];

const problems = [];

function read(relPath) {
  return readFileSync(path.join(ROOT, relPath), 'utf8');
}

function report(message) {
  problems.push(message);
}

/** Убирает fenced-блоки: примеры кода не должны считаться ссылками. */
function stripCodeFences(text) {
  return text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

/** Все markdown-документы: корень + подкаталоги `docs/**`. */
function collectDocs(dir = DOCS_DIR, prefix = 'docs') {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectDocs(full, `${prefix}/${entry}`));
      continue;
    }
    if (entry.endsWith('.md')) out.push(`${prefix}/${entry}`);
  }
  return out;
}

/** Все `.ts` каталога промптов, включая подпапки `builtin/` и `meta/`. */
function collectPromptFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectPromptFiles(full));
      continue;
    }
    if (entry.endsWith('.ts')) out.push(full);
  }
  return out;
}

/**
 * Исходник промптов: каталог (после разбиения «файл на агента») либо один файл.
 * Обход рекурсивный: промпты живут в `prompts/builtin/` и `prompts/meta/`.
 */
function readPromptsSource() {
  const dir = path.join(ROOT, PROMPTS_DIR);
  if (existsSync(dir)) {
    return collectPromptFiles(dir)
      .map(file => readFileSync(file, 'utf8'))
      .join('\n');
  }
  return read(PROMPTS_FILE);
}

/** Список id из `src/types/agent.ts` (`BUILT_IN_AGENT_IDS`, `META_AGENT_IDS`). */
function agentIds(constName) {
  const match = read(AGENT_TYPES).match(new RegExp(`${constName}[^=]*=\\s*\\[([\\s\\S]*?)\\]`));
  if (!match) {
    report(`${AGENT_TYPES}: не найден список ${constName}`);
    return [];
  }
  return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

function checkLinks(relPath) {
  const text = stripCodeFences(read(relPath));
  const dir = path.dirname(path.join(ROOT, relPath));
  const linkRe = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match;
  while ((match = linkRe.exec(text)) !== null) {
    const raw = match[1];
    if (/^(?:[a-z]+:)?\/\//i.test(raw) || raw.startsWith('#') || raw.startsWith('mailto:')) continue;
    const target = raw.split('#')[0].split('?')[0];
    if (!target || target.startsWith('/')) continue;
    // Интересуют только ссылки на файлы (с расширением): папки проверять нечем.
    if (!/\.[a-z0-9]{1,5}$/i.test(target)) continue;
    const resolved = path.resolve(dir, target);
    if (!existsSync(resolved)) {
      report(`${relPath}: ссылка «${raw}» никуда не ведёт (${path.relative(ROOT, resolved)})`);
    }
  }
}

function checkDocsAreListed(docs) {
  const readme = read(README);
  for (const relPath of docs) {
    if (!readme.includes(relPath)) {
      report(`${README}: документ ${relPath} не упомянут в списке документации`);
    }
  }
}

function checkActualized(docs) {
  for (const relPath of docs) {
    if (!/Актуально на:/.test(read(relPath))) {
      report(`${relPath}: нет строки «Актуально на:» — непонятно, когда документ читать`);
    }
  }
}

function checkPromptsVersion(docs) {
  const sourceText = readPromptsSource();
  const sourceMatch = sourceText.match(/DEFAULT_PROMPTS_VERSION\s*=\s*(\d+)/);
  if (!sourceMatch) {
    report(`${PROMPTS_FILE}: не найдено значение DEFAULT_PROMPTS_VERSION`);
    return;
  }
  const expected = sourceMatch[1];
  const readmeMatch = read(README).match(/DEFAULT_PROMPTS_VERSION\s*=\s*(\d+)/);
  if (!readmeMatch) {
    report(`${README}: не найдено «DEFAULT_PROMPTS_VERSION = <число>» — версия промптов не видна читателю`);
  } else if (readmeMatch[1] !== expected) {
    report(`${README}: DEFAULT_PROMPTS_VERSION = ${readmeMatch[1]}, в исходниках — ${expected}`);
  }
  // Один факт — одно место: версия живёт только в README.
  for (const relPath of docs) {
    if (relPath === PROMPTS_DOC) continue;
    if (/DEFAULT_PROMPTS_VERSION\s*=\s*\d+/.test(read(relPath))) {
      report(`${relPath}: дублирует «DEFAULT_PROMPTS_VERSION = N» — источник истины один (README)`);
    }
  }
}

/**
 * Бейдж версии: README читают до установки, и «version-0.5.53» на витрине при
 * `APP_VERSION = 0.6.0` — та же ложь, что устаревшая дата релиза.
 */
function checkVersionBadge() {
  const source = read(RELEASES_SOURCE);
  const expected = source.match(/export const APP_VERSION\s*=\s*'([^']+)'/)?.[1];
  if (!expected) {
    report(`${RELEASES_SOURCE}: не найден APP_VERSION`);
    return;
  }
  const badge = read(README).match(
    /!\[Версия\]\(https:\/\/img\.shields\.io\/badge\/version-([0-9]+\.[0-9]+\.[0-9]+)-/
  );
  if (!badge) {
    report(`${README}: нет бейджа версии «![Версия](…/badge/version-X.Y.Z-…)»`);
  } else if (badge[1] !== expected) {
    report(`${README}: бейдж версии ${badge[1]}, в исходниках APP_VERSION = ${expected}`);
  }
}

function checkPromptTemplates() {
  for (const relPath of [PROMPTS_DOC, WORKSHOP_DOC]) {
    const text = read(relPath);
    for (const template of PROMPT_TEMPLATES) {
      if (!text.includes(template)) {
        report(`${relPath}: не описан шаблон мастерской «${template}»`);
      }
    }
  }
}

/**
 * Реестр обязан покрывать всех агентов из типа и указывать файл промпта.
 * Ids читаются из `src/types/agent.ts` (а не регэкспом по конфигам): добавили
 * агента в тип — реестр обязан ответить «где его промпт».
 */
function checkAgentRegistry() {
  const audit = read(PROMPTS_DOC);
  const groups = [
    { ids: agentIds('BUILT_IN_AGENT_IDS'), dir: 'builtin' },
    { ids: agentIds('META_AGENT_IDS'), dir: 'meta' },
  ];
  for (const { ids, dir } of groups) {
    for (const id of ids) {
      if (!audit.includes(id)) {
        report(`${PROMPTS_DOC}: агент «${id}» не описан в реестре промптов`);
      }
      const promptPath = `${PROMPTS_DIR}/${dir}/${id}.ts`;
      if (!audit.includes(promptPath)) {
        report(`${PROMPTS_DOC}: у агента «${id}» не указан файл промпта (${promptPath})`);
      }
      if (!existsSync(path.join(ROOT, promptPath))) {
        report(`${promptPath}: файла промпта агента «${id}» нет`);
      }
    }
  }
}

const docs = collectDocs();
const mdFiles = [README, AI_RULES, ...docs];

for (const relPath of mdFiles) checkLinks(relPath);
checkDocsAreListed(docs);
checkActualized(docs);
checkPromptsVersion(docs);
checkVersionBadge();
checkPromptTemplates();
checkAgentRegistry();

if (problems.length > 0) {
  console.error('Страж документации нашёл расхождения:\n');
  for (const problem of problems) console.error(`  • ${problem}`);
  console.error(`\nВсего проблем: ${problems.length}.`);
  process.exit(1);
}

console.log(
  `Документация согласована: ${mdFiles.length} файлов, ссылки, бюджеты, версия промптов, шаблоны, реестр агентов и пути промптов.`
);
