import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC_POSIX = SRC.split('\\').join('/');

interface SourceFile {
  path: string;
  text: string;
}

function collectSources(dir: string, out: SourceFile[] = []): SourceFile[] {
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') collectSources(full, out);
      continue;
    }
    if (entry.endsWith('.tsx') || entry.endsWith('.ts')) {
      out.push({ path: full.split('\\').join('/'), text: readFileSync(full, 'utf8') });
    }
  }
  return out;
}

/** Комментарии упоминают раннеры как примеры — страж смотрит только на код. */
const stripComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Вызовы API-раннеров. Каждый такой вызов — обращение в API провайдера, поэтому
 * файл обязан решить канал: либо позвать резолвер, либо честно попасть в
 * allowlist с причиной.
 */
const API_RUNNERS = [
  'runStage',
  'runReviser',
  'runCritic',
  'runBetaReader',
  'runEditor',
  'runContinuityChecker',
  'runPromptAdapter',
  'runBriefSeeder',
  'runBookArchitect',
  'runCollectionArchitect',
  'runBookIdeaInventor',
  'runIdeaDeveloper',
  // Служебные агенты: сжатие Библии, правила стиля, паспорт главы, финал.
  // Они тоже тратят ключ, поэтому обязаны решать канал так же, как этапы.
  'runBibleCompactor',
  'runStyleSecretary',
  'runChapterMeta',
  'runFinalizer',
  'runFinaleAudit',
];

/**
 * Вызов, а не объявление: `export async function runReviser(` — это определение
 * агента в `agents/runner/*`, а не обращение в API. Негативный lookbehind на
 * `function ` отсекает объявления и оставляет настоящие вызовы.
 */
const RUNNER_CALL = new RegExp(`(?<!function )\\b(?:${API_RUNNERS.join('|')})\\s*\\(`);

/** Чем файл доказывает, что канал решён (или что вызов — не «молча в API»). */
const CHANNEL_DECISIONS = [
  'resolveStageChannel',
  'resolveAgentChannel',
  'resolveManualStageChannel',
  'resolveDefaultStageChannel',
  'openExternalStage',
  'isExternalForRun',
  'stageChannelForRun',
  'resolveBookImportChannel',
  'resolveImportChannel',
  // Служебные агенты: канал решает `resolveMetaChannel` через обёртку агента.
  // Обёртки перечислены поимённо — так видно, что решение принимается ими, а не
  // «где-то рядом».
  'resolveMetaChannel',
  'bibleCompactionChannel',
  'styleSecretaryChannel',
  'chapterMetaChannel',
  'finaleChannel',
  'finaleAuditLlmAllowed',
  // Шов ручного запуска (`utils/launchChannel`): сессия рабочей зоны + резолвер.
  // Эти имена — единственный законный способ спросить «куда уйдёт» из входа;
  // прямой `*Channel(book)` в диалоге снова потерял бы сегмент зоны.
  'launchStageChannel',
  'launchAgentChannel',
  'launchMetaChannel',
  'launchWorldChannel',
  'getSessionChannel',
  'sessionOrDefaultChannel',
];

/**
 * Файлы, где канал решён не здесь. Причина обязательна: allowlist без объяснения
 * через месяц превращается в «здесь можно».
 */
const ALLOWED: Record<string, string> = {
  'agents/runner/stageRunner.ts':
    'диспетчер этапа: канал решён вызывающим — `isExternalForRun` в прогоне и `openExternalStage` в ручном контуре',
  'hooks/continuousRevisionStage.ts':
    'канал решает `useContinuousGeneration` и передаёт `isExternalForRun` в deps',
  'components/projects/wizard/buildWizardStructure.ts':
    'структура книги собирается по явному выбору канала в мастере: API-вызов — следствие выбора, а не умолчание',
  'utils/bibleCompaction.ts':
    'движок сжатия Библии — это и есть API-ветка: вызывается только когда автор выбрал «API» (`bibleCompactionChannel` в `BibleCompactionDialog`), внешний проход идёт через `BibleCompactionChat`',
  'components/workspace/useAgentRuns.ts':
    'канал решает `useStageChannel` (шов `launchAgentChannel`): обработчики спрашивают `runsInChat` и уходят в чат через `openStageInChat` (в `useAgentRuns` — через общий `openChatStage`), раннер зовётся только после этого',
  'components/workspace/useWorkspaceCommands.ts':
    'обращение `runStage()` — метод рабочей зоны (команда запуска), а не вызов API: канал решается внутри воркспейса',
  'hooks/continuousChapterMetaPause.ts':
    'канал паспорта главы решён вызывающим (`chapterMetaChannel` в `useContinuousGeneration`) и приходит сюда готовым решением `apiAllowed`',
};

/** Где вообще ищем: ручные и авто-пути обращения к агентам. */
const SCANNED_DIRS = ['components', 'hooks', 'agents/runner', 'stores', 'utils'];

/** Имена шва: ими вход спрашивает «куда уйдёт» и только ими. */
const SEAM = [
  'launchStageChannel',
  'launchAgentChannel',
  'launchMetaChannel',
  'launchWorldChannel',
  'getSessionChannel',
  'sessionOrDefaultChannel',
];

/**
 * Входы: места, откуда автор запускает агента. Причина рядом — чтобы список
 * читался как «что мы считаем входом», а не как перечень популярных файлов.
 *
 * Панели `agents-config` (Пайплайны, список служебных, карточка этапа) сюда не
 * входят осознанно: они описывают конфигурацию, а сессия зоны к ней не относится —
 * иначе справка начнёт врать о том, что случится при прогоне.
 */
const ENTRY_FILES: Record<string, string> = {
  'components/style/StyleRulesDialog.tsx': '«Обобщить» в правилах стиля',
  'components/workspace/chapterMetaRun.ts': 'запуск «Паспорта главы»',
  'components/workspace/ContextPanel.tsx': 'вход в «Паспорт главы» из панели',
  'components/workspace/useRunContext.ts': 'свежесть Библии мира',
  'components/workspace/ChapterHistoryDialog.tsx': 'история главы (мир)',
  'components/workspace/FinaleDialog.tsx': 'диалог финала (план и аудит)',
  'components/cover/CoverDialog.tsx': 'обложка',
  'components/bible/BibleCompactionDialog.tsx': 'сжатие Библии',
  'components/bible/BookBible.tsx': 'вход в сжатие Библии из Библии книги',
  'components/workspace/PromptAdapterDialog.tsx': 'адаптер промптов',
  'components/workspace/CreativeBriefCard.tsx': 'пересев замысла',
  'components/workspace/ContinuousGeneration.tsx': 'непрерывный прогон',
  'components/projects/SetupWizard.tsx': 'мастер книги: структура и адаптер',
  'components/projects/wizard/wizardDraft.ts': 'режимы этапов черновика мастера',
  'components/projects/wizard/BookIdeaDialog.tsx': 'замысел книги',
  'components/projects/wizard/useBriefDeveloper.ts': 'уточнение замысла',
  'components/projects/WorkSummaryDialog.tsx': 'сводка работы',
  'components/projects/ContinuationDialog.tsx': 'продолжение работы',
  'components/transfer/bookImport/BookImportSession.tsx': 'импорт книги',
  'components/agents-config/library/LibraryImportWizard.tsx': 'импорт Библиотеки',
};

describe('обработчики ручных агентов уважают внешний канал', () => {
  /**
   * Таблица «обработчик → агент». Обработчик без проверки канала молча тратил бы
   * ключ API при режиме «Внешний чат»: именно так «Обновить Библию мира» уходил
   * в API, пока остальные агенты открывали диалог этапа.
   */
  const HANDLERS: Array<{ handler: string; agentId: string }> = [
    { handler: 'handleRunOutliner', agentId: 'outliner' },
    { handler: 'handleRunEditor', agentId: 'editor' },
    { handler: 'handleRunExtractor', agentId: 'entityExtractor' },
    { handler: 'handleRunContinuity', agentId: 'continuityChecker' },
    { handler: 'handleRunBetaReader', agentId: 'betaReader' },
    { handler: 'handleRunCritic', agentId: 'critic' },
    { handler: 'handleRunCustomAgent', agentId: 'свой агент (id приходит аргументом)' },
  ];

  const source = readFileSync(
    resolve(SRC, 'components/workspace/useAgentRuns.ts'),
    'utf8'
  );

  /** Тело стрелочной функции: от `const имя =` до строки `  };`. */
  function handlerBody(name: string): string {
    const start = source.indexOf(`const ${name} = `);
    if (start < 0) return '';
    const rest = source.slice(start);
    const end = rest.search(/\n {2}\};/);
    return end < 0 ? rest : rest.slice(0, end);
  }

  it('каждый обработчик решает канал до вызова API', () => {
    for (const { handler, agentId } of HANDLERS) {
      const body = handlerBody(handler);
      expect(body, `${handler} (${agentId}) не найден`).not.toBe('');
      expect(body.includes('runsInChat'), `${handler} не проверяет канал (${agentId})`).toBe(true);
      // Обработчик может звать шов напрямую или через общий вход
      // `openChatStage`, который добавляет автору причину, если мост ещё не готов.
      expect(
        body.includes('openStageInChat') || body.includes('openChatStage'),
        `${handler} не открывает диалог этапа (${agentId})`
      ).toBe(true);
    }
  });

  it('канал решается раньше вызова API-раннера', () => {
    for (const { handler, agentId } of HANDLERS) {
      const body = handlerBody(handler);
      const call = body.search(RUNNER_CALL);
      // Раннера в теле может не быть вовсе (например, свой агент идёт через
      // диалог этапа) — тогда проверять нечего.
      if (call < 0) continue;
      const channel = body.indexOf('runsInChat');
      expect(channel, `${handler} (${agentId}): вызов API до решения канала`).toBeLessThan(call);
    }
  });

  it('проверка канала стоит раньше проверки ключа API', () => {
    for (const { handler } of HANDLERS) {
      const body = handlerBody(handler);
      const channel = body.indexOf('runsInChat');
      const key = body.indexOf('checkKeyBeforeRun');
      if (key < 0) continue;
      expect(channel, `${handler}: канал должен решаться до ключа`).toBeLessThan(key);
    }
  });
});

describe('канал обращения: нет молчаливых вызовов API', () => {
  const files = SCANNED_DIRS.flatMap(dir => collectSources(resolve(SRC, dir)));

  it('каждый файл с API-раннером решает канал или объяснён в allowlist', () => {
    const offenders: string[] = [];

    for (const file of files) {
      const code = stripComments(file.text);
      if (!RUNNER_CALL.test(code)) continue;
      const relative = file.path.replace(`${SRC_POSIX}/`, '');
      if (CHANNEL_DECISIONS.some(marker => code.includes(marker))) continue;
      if (ALLOWED[relative]) continue;
      offenders.push(relative);
    }

    expect(offenders).toEqual([]);
  });

  it('каждый вход спрашивает шов, а не настройку', () => {
    const offenders: string[] = [];

    for (const [relative, reason] of Object.entries(ENTRY_FILES)) {
      const code = stripComments(readFileSync(resolve(SRC, relative), 'utf8'));
      if (SEAM.some(marker => code.includes(marker))) continue;
      offenders.push(`${relative} — ${reason}`);
    }

    expect(offenders).toEqual([]);
  });

  it('описание конфигурации не притворяется входом', () => {
    const both = Object.keys(ENTRY_FILES).filter(path => ALLOWED[path]);
    expect(both).toEqual([]);
  });

  it('allowlist не содержит лишних записей', () => {
    const used = new Set(
      files
        .filter(file => RUNNER_CALL.test(stripComments(file.text)))
        .map(file => file.path.replace(`${SRC_POSIX}/`, ''))
    );
    const stale = Object.keys(ALLOWED).filter(path => !used.has(path));
    expect(stale).toEqual([]);
  });
});
