#!/usr/bin/env node
/**
 * Страж секретов и чистоты состава репозитория.
 *
 * Сканирует только **отслеживаемые** файлы (`git ls-files`), чтобы не падать
 * на локальных черновиках автора — они обязаны быть в `.gitignore`, но не
 * удаляются. Проверяет два разных вопроса:
 *
 *  1. `content` — типовые ключи, токены, JWT, приватные ключи, пары логин:пароль
 *     в URL и assignments вида `apiKey: '…'`.
 *  2. `path` — в git не должны попасть рукописи, бэкапы, логи, сборки, ключи и
 *     локальные рабочие файлы (`HANDOFF.md`, `experiments/`, `opencode-bridge`).
 *
 * Ключевое обещание: **сам секрет никогда не печатается**. В выводе только
 * `путь:строка — правило: что сделать`. Подозрительные заглушки из тестов
 * (`sk-or-v1-test`, `user:pass@example`) отфильтровываются по маркерам,
 * чтобы страж не приучил к красному «почти всегда ложному» сигналу.
 *
 * Использование:
 *   node scripts/check-secrets.mjs
 *   node scripts/check-secrets.mjs --list
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

const CONTENT_RULES = [
  {
    id: 'private-key',
    pattern: /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/g,
    hint: 'приватный ключ в репозитории — отзовите его и храните вне проекта',
  },
  {
    id: 'provider-key',
    pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
    hint: 'похоже на ключ API провайдера — храните его в .env/localStorage, не в git',
  },
  {
    id: 'google-key',
    pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    hint: 'похоже на ключ Google API — уберите из репозитория',
  },
  {
    id: 'github-token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    hint: 'похоже на персональный токен GitHub — отзовите его',
  },
  {
    id: 'slack-token',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
    hint: 'похоже на токен Slack — отзовите его',
  },
  {
    id: 'aws-key',
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    hint: 'похоже на ключ AWS — отзовите его',
  },
  {
    id: 'jwt',
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    hint: 'похоже на JWT — не коммитьте действующий токен',
  },
  {
    id: 'bearer-token',
    pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi,
    hint: 'токен в заголовке — замените на образец без значения',
  },
  {
    id: 'secret-assignment',
    pattern: /\b(?:api[_-]?key|x-(?:api|goog|provider|image)-key|authorization|access[_-]?token|refresh[_-]?token|client[_-]?secret|proxy[_-]?auth[_-]?token)\s*[:=]\s*["']?([A-Za-z0-9._/+~=-]{16,})/gi,
    hint: 'назначение секрета с конкретным значением — оставьте пустым или возьмите из окружения',
  },
  {
    id: 'env-secret',
    pattern: /^[A-Z0-9_]*(?:API_KEY|TOKEN|SECRET|PASSWORD|PRIVATE_KEY)=([^\s#]+)$/gm,
    hint: 'заполненная переменная секрета — образец должен быть пустым',
  },
  {
    id: 'url-credentials',
    pattern: /https?:\/\/[^/\s:?@]+:[^/\s@]+@/gi,
    hint: 'логин:пароль в адресе — вынесите в окружение и замаскируйте',
  },
];

const PATH_RULES = [
  {
    id: 'env-file',
    pattern: /(^|\/)\.env($|\.[^.]+$)/,
    allow: (path) => path === '.env.example',
    hint: 'реальные .env не публикуются; образец — .env.example',
  },
  {
    id: 'key-file',
    pattern: /\.(pem|key|p12|pfx|kdbx)$/i,
    hint: 'файл ключа/сертификата не должен попадать в git',
  },
  {
    id: 'backup-file',
    pattern: /\.(bak|backup|zip|7z|tar|tgz|gz|sqlite|db|dump)$/i,
    hint: 'резервная копия для передачи не должна попадать в репозиторий',
  },
  {
    id: 'log-file',
    pattern: /\.(log|out)$/i,
    hint: 'журнал прогона/сборки не публикуется',
  },
  {
    id: 'build-output',
    pattern: /(^|\/)(dist|dist-ssr|dist-desktop|release-desktop|node_modules|test-results|playwright-report)(\/|$)/,
    hint: 'собранные файлы и результаты тестов исключены через .gitignore',
  },
  {
    id: 'local-work',
    pattern: /(^|\/)(HANDOFF\.md|experiments|opencode-bridge\.mjs|\.audit-loop|\.serena|\.ctx|\.analytics)(\/|$)/,
    hint: 'локальные рабочие файлы исключены через .gitignore, удалять их не нужно',
  },
  {
    id: 'manuscript-file',
    pattern: /\.(docx|fb2|epub|pdf)$/i,
    hint: 'рукопись/готовая книга не должна попадать в публичный репозиторий',
  },
];

/**
 * Маркеры заглушек и ссылок на код: тесты, документация и обычные выражения
 * (`process.env.KEY`, `event.target.value`) обязаны оставаться зелёными.
 */
const PLACEHOLDER = /test|example|dummy|fake|placeholder|sample|redacted|changeme|your[_-]?key|xxxx+|abcdef+|123456|user:pass|qwerty|process\.env|import\.meta\.env|event\.target|\.value\b|\benv\.[A-Z_]+/i;

const problems = [];

function trackedFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
  return out
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .filter(path => !path.endsWith('/'));
}

function checkPath(path) {
  for (const rule of PATH_RULES) {
    if (!rule.pattern.test(path)) continue;
    if (rule.allow?.(path)) continue;
    problems.push(`${path} — path:${rule.id}: ${rule.hint}`);
  }
}

function checkContent(path) {
  let buffer;
  try {
    buffer = readFileSync(resolve(ROOT, path));
  } catch {
    return;
  }
  // Бинарные файлы (иконки, шрифты) не разбираем: у них свой путь проверки.
  if (buffer.includes(0) || buffer.length > 2_000_000) return;
  const source = buffer.toString('utf8');
  // Учебные фикстуры (например, тест редакции секретов) могут содержать
  // заведомо вымышленные образцы. Исключение — только явной пометкой в шапке
  // файла или на конкретной строке, а не правилом по имени каталога.
  const header = source.split('\n', 5).join('\n');
  if (header.includes('secret-allow-file:')) return;

  for (const rule of CONTENT_RULES) {
    rule.pattern.lastIndex = 0;
    let match;
    while ((match = rule.pattern.exec(source)) !== null) {
      const found = match[0];
      const lineStart = source.lastIndexOf('\n', match.index - 1) + 1;
      const lineEnd = source.indexOf('\n', match.index);
      const lineText = source.slice(lineStart, lineEnd === -1 ? source.length : lineEnd);
      if (!PLACEHOLDER.test(found.toLowerCase()) && !lineText.includes('secret-allow:')) {
        const line = source.slice(0, match.index).split('\n').length;
        // Никакого `found` в выводе: даже подозрение не должно стать публикацией ключа.
        problems.push(`${path}:${line} — ${rule.id}: ${rule.hint}`);
      }
      if (match[0].length === 0) rule.pattern.lastIndex += 1;
    }
  }
}

if (process.argv.includes('--list')) {
  for (const rule of [...CONTENT_RULES, ...PATH_RULES]) {
    console.log(`${rule.id}: ${rule.hint}`);
  }
  process.exit(0);
}

const files = trackedFiles();
for (const path of files) checkPath(path);
for (const path of files) checkContent(path);

if (problems.length > 0) {
  console.error('Стражи секретов не пройдены:\n');
  for (const problem of problems.slice(0, 100)) console.error(`  ${problem}`);
  if (problems.length > 100) console.error(`  … и ещё ${problems.length - 100}`);
  console.error(`\nВсего: ${problems.length}. Правила — \`node scripts/check-secrets.mjs --list\`.`);
  process.exit(1);
}

console.log(`Секретов и лишних файлов не найдено: проверено ${files.length} отслеживаемых файлов.`);
