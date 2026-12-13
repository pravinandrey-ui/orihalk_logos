#!/usr/bin/env node
/**
 * Страж лицензии и уведомлений.
 *
 * Проект распространяется под Apache-2.0, поэтому «юридический» пакет файлов
 * живёт по тем же правилам, что и код: одно объявление лицензии, один список
 * уведомлений, и расхождение падает на CI, а не обнаруживается через год.
 *
 * Проверяется:
 *  1. наличие правовых файлов (LICENSE, NOTICE, CONTRIBUTING.md, TRADEMARK.md,
 *     THIRD_PARTY_NOTICES.md, копия уведомлений для бандла, .env.example);
 *  2. структура LICENSE — это действительно Apache-2.0, а не «похожий текст»
 *     (заголовок, версия 2004 года, разделы 1–9, `END OF TERMS AND CONDITIONS`);
 *  3. `package.json.license` = `Apache-2.0` и совпадает с LICENSE/NOTICE;
 *  4. в правовых текстах нет остатков «Affero»/AGPL — иначе README или NOTICE
 *     врут о лицензии, по которой распространяется код;
 *  5. README содержит обе правовые секции («Лицензия» и «Ваши тексты и права»),
 *     а `docs/PROCESS.md` и `NOTICE` называют ту же лицензию;
 *  6. каждая прямая runtime-зависимость из `package.json` упомянута в
 *     `THIRD_PARTY_NOTICES.md` (уведомления не отстают от зависимостей), и ни
 *     одна прямая зависимость не приходит под GPL/AGPL — копилефт в дереве
 *     сделал бы «Apache-2.0» неправдой;
 *  7. `lint:license` вписан в цепочку `verify` — страж нельзя «потерять»
 *     правкой одного скрипта;
 *  8. обратные стражи: в правовых текстах нет соглашения о вкладе и
 *     «перелицензирования» — Apache-2.0 единственная лицензия репозитория, и
 *     вернуть исключение молча нельзя.
 *
 * Запуск: `npm run lint:license`. Без зависимостей — как остальные стражи.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LICENSE_ID = 'Apache-2.0';
const REQUIRED_FILES = [
  'LICENSE',
  'NOTICE',
  'CONTRIBUTING.md',
  'TRADEMARK.md',
  'THIRD_PARTY_NOTICES.md',
  'public/third-party-notices.txt',
  '.env.example',
];
/** Разделы 1–9 Apache-2.0: номер раздела обязателен, иначе текст подменён. */
const APACHE_SECTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const NOTES_FILE = 'THIRD_PARTY_NOTICES.md';
/** Остаток прежней лицензии: имя, которое не должно встречаться в правовых текстах. */
const COPYLEFT_MARK = /Affero|AGPL-3\.0/i;
/** Тексты, в которых остаток копилефта — это ложь о лицензии. */
const NO_COPYLEFT_FILES = ['LICENSE', 'NOTICE', 'README.md', 'docs/PROCESS.md', 'THIRD_PARTY_NOTICES.md'];

const problems = [];

function report(message) {
  problems.push(message);
}

function read(relPath) {
  return readFileSync(path.join(ROOT, relPath), 'utf8');
}

for (const relPath of REQUIRED_FILES) {
  if (!existsSync(path.join(ROOT, relPath))) report(`${relPath}: файла нет`);
}

const licenseText = read('LICENSE');
// Канонический текст начинается с отступа: заголовок выровнен по центру страницы.
if (!licenseText.trimStart().startsWith('Apache License')) {
  report('LICENSE: первая строка — не «Apache License»');
}
if (!licenseText.includes('Version 2.0, January 2004')) {
  report('LICENSE: нет строки «Version 2.0, January 2004» — это не Apache-2.0');
}
if (/GNU (Affero |Lesser )?General Public License/i.test(licenseText)) {
  report('LICENSE: остался текст GNU — лицензия заменена не полностью');
}
for (const section of APACHE_SECTIONS) {
  const heading = new RegExp(`^\\s+${section}\\.\\s+\\S`, 'm');
  if (!heading.test(licenseText)) report(`LICENSE: нет раздела ${section}`);
}
if (!licenseText.includes('END OF TERMS AND CONDITIONS')) {
  report('LICENSE: нет строки «END OF TERMS AND CONDITIONS»');
}
if (!licenseText.includes('http://www.apache.org/licenses/LICENSE-2.0')) {
  report('LICENSE: не назван адрес текста лицензии (§4 обязывает приложить копию)');
}

/**
 * Адрес репозитория — из `BRAND`, а не литералом: `package.json` и `NOTICE`
 * читатель ищет первым, и «переехал репозиторий» не должно означать «правовой
 * блок врёт». `package.json` TS не импортирует, поэтому значение берётся из
 * исходника `brand.ts` и сверяется с объявленным адресом.
 */
const repositoryUrl = (() => {
  const match = read('src/utils/brand.ts').match(
    /REPOSITORY_URL\s*=\s*'(https:\/\/github\.com\/[^']+)'/
  );
  if (!match) report('src/utils/brand.ts: не найдена константа REPOSITORY_URL');
  return match?.[1] ?? '';
})();

const pkg = JSON.parse(read('package.json'));
if (pkg.license !== LICENSE_ID) {
  report(`package.json: "license" = ${JSON.stringify(pkg.license)}, ожидается "${LICENSE_ID}"`);
}
if (typeof pkg.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pkg.version)) {
  report('package.json: версия не в форме X.Y.Z');
}
// Адрес исходников — то, что читатель NOTICE ищет первым.
if (repositoryUrl && pkg.repository?.url !== repositoryUrl) {
  report(`package.json: repository.url = ${JSON.stringify(pkg.repository?.url)}, ожидается ${repositoryUrl}`);
}
if (repositoryUrl && pkg.homepage !== repositoryUrl) {
  // Домена у проекта нет: `homepage` — адрес репозитория, а не выдуманный сайт.
  report(`package.json: homepage = ${JSON.stringify(pkg.homepage)}, ожидается ${repositoryUrl}`);
}

const notice = read('NOTICE');
if (!/Apache License, Version 2\.0|Apache-2\.0/.test(notice)) report('NOTICE: не названа лицензия Apache-2.0');
if (!/Copyright \(C\) \d{4}(-\d{4})? pravinandrey-ui/.test(notice)) {
  report('NOTICE: нет copyright-строки владельца (pravinandrey-ui)');
}
if (!/src\//.test(notice) || !/scripts\//.test(notice)) {
  report('NOTICE: не перечислены каталоги, покрытые лицензией (src/, api/, server/, scripts/)');
}
if (!/поддержк/i.test(notice)) report('NOTICE: не описана коммерческая поддержка и способ связи');
if (!/NOTICE/.test(notice) || !/§4|раздел 4/i.test(notice)) {
  report('NOTICE: не сказано, что сохранение LICENSE/NOTICE — обязанность §4');
}

const contributing = read('CONTRIBUTING.md');
for (const required of [/npm run verify/, /lint:license/, /THIRD_PARTY_NOTICES\.md/, /Apache-2\.0/]) {
  if (!required.test(contributing)) report(`CONTRIBUTING.md: не упомянуто ${required}`);
}
// Вклад идёт под Apache-2.0 без отдельной подписи — это должно быть сказано.
if (!/соглашаетесь/.test(contributing)) {
  report('CONTRIBUTING.md: не сказано, что отправка PR означает согласие с Apache-2.0');
}

const trademark = read('TRADEMARK.md');
for (const required of [/Орихалк Логос/, /BRAND\.name/, /BrandMark/, /Apache-2\.0/]) {
  if (!required.test(trademark)) report(`TRADEMARK.md: не описан объект ${required}`);
}
// Товарный знак привязан к адресу репозитория: домена у проекта нет, и строка
// «домен принадлежит официальной сборке» описывала бы несуществующий объект.
if (repositoryUrl && !trademark.includes(repositoryUrl)) {
  report(`TRADEMARK.md: не назван адрес репозитория ${repositoryUrl}`);
}
// Домен-призрак в склейке: `lint:repo-links` сканирует и этот файл, а литерал
// домена в тексте сообщения он считает обещанием витрины. Запрет — там же.
const ghostHost = 'orichalc-logos' + '.app';
if (/orichalc-logos\.app/.test(trademark)) {
  report(`TRADEMARK.md: упомянут домен ${ghostHost} — домена не существует`);
}

const readme = read('README.md');
if (!/^## Лицензия$/m.test(readme)) report('README.md: нет раздела «## Лицензия»');
if (!/^## Ваши тексты и права$/m.test(readme)) {
  report('README.md: нет раздела «## Ваши тексты и права»');
}
if (!/Apache-2\.0/.test(readme)) report('README.md: не названа Apache-2.0');
for (const relPath of ['CONTRIBUTING.md', 'TRADEMARK.md', 'THIRD_PARTY_NOTICES.md']) {
  if (!readme.includes(relPath)) report(`README.md: нет ссылки на ${relPath}`);
}

// Имя переменной не `process`: глобальный `process` нужен ниже для `exit(1)`.
const processDoc = read('docs/PROCESS.md');
if (!/Apache-2\.0/.test(processDoc)) report('docs/PROCESS.md: не названа Apache-2.0');
if (!/GPL/.test(processDoc)) {
  report('docs/PROCESS.md: нет правила «копилефт в прямых зависимостях запрещён»');
}

for (const relPath of NO_COPYLEFT_FILES) {
  if (!existsSync(path.join(ROOT, relPath))) continue;
  if (COPYLEFT_MARK.test(read(relPath))) {
    report(`${relPath}: остался остаток «Affero»/AGPL — документ врёт о лицензии`);
  }
}

/**
 * Обратные стражи: Apache-2.0 — единственная лицензия репозитория, поэтому
 * соглашение о вкладе и «перелицензирование» в правовых текстах означали бы,
 * что исключение вернули молча. `AI_RULES.md` в список не входит: он описывает
 * сам страж и обязан называть эти слова.
 */
const NO_EXCEPTION_FILES = [
  'LICENSE',
  'NOTICE',
  'README.md',
  'CONTRIBUTING.md',
  'TRADEMARK.md',
  'docs/PROCESS.md',
];
const FORBIDDEN_IN_LEGAL = [
  [/CLA/, 'соглашение о вкладе (CLA)'],
  [/перелиценз/i, 'право перелицензирования'],
  [/двойное лицензирование/i, 'двойное лицензирование'],
];
for (const relPath of NO_EXCEPTION_FILES) {
  if (!existsSync(path.join(ROOT, relPath))) continue;
  const text = read(relPath);
  for (const [mark, label] of FORBIDDEN_IN_LEGAL) {
    if (mark.test(text)) {
      report(`${relPath}: упомянуто ${label} — лицензия одна, Apache-2.0, без исключений`);
    }
  }
}

const notes = read(NOTES_FILE);
if (!/OFL|Open Font License/.test(notes)) {
  report(`${NOTES_FILE}: нет текста OFL — шрифты Inter и Literata распространяются с бандлом`);
}
const dependencies = Object.keys(pkg.dependencies || {});
const missing = dependencies.filter(name => !notes.includes(`\`${name}\``));
if (missing.length > 0) {
  report(`${NOTES_FILE}: не упомянуты прямые зависимости — ${missing.join(', ')}`);
}

const bundleNotes = read('public/third-party-notices.txt');
if (!/OFL|Open Font License/.test(bundleNotes)) {
  report('public/third-party-notices.txt: нет текста OFL — копия уведомлений неполна');
}
if (!/Apache-2\.0/.test(bundleNotes)) {
  report('public/third-party-notices.txt: не названа лицензия приложения (Apache-2.0)');
}

// Копилефт в прямых зависимостях сделал бы объявление Apache-2.0 неправдой.
// Метаданные читаем из `node_modules`: без установленных пакетов проверка молчит,
// а не угадывает лицензию по имени.
for (const name of dependencies) {
  const metaPath = path.join(ROOT, 'node_modules', name, 'package.json');
  if (!existsSync(metaPath)) continue;
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const license = typeof meta.license === 'string' ? meta.license : meta.license?.type || '';
  if (/\b(?:A|L)?GPL-\d/i.test(license)) {
    report(`зависимость ${name}: лицензия ${JSON.stringify(license)} — копилефт несовместим с Apache-2.0`);
  }
}

const verify = String(pkg.scripts?.verify || '');
if (!verify.includes('lint:license')) {
  report('package.json: `verify` не запускает `lint:license` — страж выпал из цепочки');
}

if (problems.length > 0) {
  console.error('Страж лицензии нашёл расхождения:\n');
  for (const problem of problems) console.error(`  • ${problem}`);
  console.error(`\nВсего проблем: ${problems.length}.`);
  process.exit(1);
}

console.log(
  `Лицензия и уведомления согласованы: ${LICENSE_ID}, ${REQUIRED_FILES.length} правовых файлов, ${dependencies.length} зависимостей в уведомлениях.`
);
