/** Служебные агенты: структура книги, посев из брифа, саммари произведения. */

import { Book } from '../../types/book';
import { renderTargetAudience } from '../../data/styleInstruction';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { resolvePromptVariables } from '../../utils/chapterVolume';
import { applyPromptVariables } from '../../utils/promptVariables';
import { getRelevantContext } from '../../utils/contextBuilder';
import { cleanGeneratedProse } from '../../utils/proseCleaner';
import { extractJsonObject } from '../../utils/jsonExtract';
import { asRecord, asString, errorMessage } from '../../utils/jsonValue';
import { normalizeChapterTitle } from '../../utils/chapterTitle';
import { buildCreativeBriefContext } from '../../types/creativeBrief';
import { BriefIdeaPromptContext, buildBriefIdeaPrompt } from '../../utils/externalPrompt';
import { BriefSeed, buildBriefSeed } from '../../utils/briefSeed';
import { BriefSeedResultSchema, WorkSummaryResultSchema } from '../schemas';
import type { WorkSummary } from '../../types/summary';

import { callWithFallback, cleanJsonString, isUserAbort } from './call';
import { agentCallRoute, resolveCallRoute } from '../../utils/stageModelRouting';
import type { StageModelRoute } from '../../types/pipeline';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { finaleLlmAllowed } from './finaleAgents';
import type { TokenHandler } from './context';


// 9. Архитектор книги — структура всего произведения (весь список глав с планами).
// Промпт живёт в конфиге служебного агента `bookArchitect` и редактируется в UI.
/**
 * Разбор ответа «Архитектора книги» — один для API и внешнего чата.
 *
 * Сначала JSON (обёртки вокруг допустимы), затем резервный разбор нумерованного
 * списка: чат-ответы часто приходят текстом, и терять из-за этого всю структуру
 * было бы хуже, чем принять список без планов.
 */
export function parseBookOutlineText(
  raw: string,
  max: number
): Array<{ title: string; plan: string }> {
  const cleaned = extractJsonObject(cleanGeneratedProse(raw));
  try {
    const parsed = JSON.parse(cleaned);
    const arr = Array.isArray(parsed) ? parsed : parsed?.chapters;
    if (Array.isArray(arr) && arr.length > 0) {
      const result = arr
        .map((raw, i: number) => {
          const item = asRecord(raw);
          return {
            // Тот же нормализатор, что и у ручного ввода: 3–7 слов, без хвостов.
            title: normalizeChapterTitle(asString(item?.title), `Глава ${i + 1}`),
            plan: asString(item?.plan).trim(),
          };
        })
        .filter(item => item.title || item.plan);
      if (result.length > 0) return result.slice(0, max);
    }
  } catch {
    /* переходим к текстовому разбору ниже */
  }

  // Резервный разбор нумерованного/маркированного списка.
  const result: Array<{ title: string; plan: string }> = [];
  for (const line of cleanGeneratedProse(raw).split('\n')) {
    const trimmed = line.trim();
    const match = trimmed.match(/^(?:Глава\s*)?(\d+)[.):\s-]+(.+)$/i);
    if (!match) continue;
    const body = match[2].trim();
    const [maybeTitle] = body.split(/\s[—–-]\s|:\s/);
    const title = normalizeChapterTitle(maybeTitle, `Глава ${match[1]}`);
    result.push({ title, plan: body });
  }
  return result.slice(0, max);
}

/**
 * User-промпт «Архитектора книги» — один для API и внешнего чата.
 *
 * Аудитория влияет на структуру (темп, число арок), поэтому она в тексте, как у
 * прозаика и критика; замысел уходит полным блоком, чтобы названия глав были
 * согласованы с брифом.
 */
export function buildBookArchitectUserPrompt(book: Book, chapterCount: number): string {
  const context = getRelevantContext(book, 1);
  const audience = renderTargetAudience(book.targetAudience).trim();
  const briefContext = buildCreativeBriefContext(book.creativeBrief, 'full');
  return `${context}\n\n---\n[ОБЩИЙ ЗАМЫСЕЛ КНИГИ]\nНазвание: ${book.title}\nЖанр: ${book.genre}\nСинопсис: ${book.synopsis || 'не задан'}${audience ? `\n${audience}` : ''}\n\nСпланируй структуру книги ровно из ${chapterCount} глав. Верни JSON согласно формату.${briefContext}`;
}

export async function runBookArchitect(
  book: Book,
  chapterCount: number,
  onToken?: TokenHandler
): Promise<Array<{ title: string; plan: string }>> {
  const agent = getEffectiveAgentConfig('bookArchitect', book);
  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    buildBookArchitectUserPrompt(book, chapterCount),
    agent.temperature,
    true,
    agent.name,
    onToken,
    agent.maxTokens,
    agentCallRoute(agent.id, book),
    book.id
  );
  return parseBookOutlineText(raw, chapterCount);
}

/**
 * Мета-агент «Сеятель из брифа»: уточняет структуру книги из разобранного
 * замысла (главы, сюжетные линии/арки, персонажи, локации). При любой ошибке
 * (нет ключа, невалидный JSON) возвращает детерминированный сид — кнопка
 * «Сформировать структуру из брифа» всегда даёт результат.
 */
/**
 * User-промпт «Сеятеля из брифа» — один для API и внешнего чата.
 *
 * Паритет каналов держится на этом билдере: API-вызов и промпт для чата
 * собираются из одного текста, поэтому разбор ответа (`BriefSeedResultSchema`)
 * даёт одинаковый результат. Книга передаётся явно — забытая книга в промпте
 * была бы ошибкой компиляции, а не тихим дефолтом.
 */
export function buildBriefSeederUserPrompt(book: Book, chapterCount: number): string {
  const context = getRelevantContext(book, 1);
  const briefContext = buildCreativeBriefContext(book.creativeBrief, 'full');
  return `${context}\n\n---\n[ОБЩИЙ ЗАМЫСЕЛ КНИГИ]\nНазвание: ${book.title}\nЖанр: ${book.genre}\nСинопсис: ${book.synopsis || 'не задан'}\nЦелевое число глав: ${chapterCount}\n${briefContext}\n\nСформируй структуру книги из замысла (главы, сюжетные линии, персонажи, локации). Верни JSON согласно формату.`;
}

export async function runBriefSeeder(book: Book, chapterCount: number): Promise<BriefSeed> {
  const agent = getEffectiveAgentConfig('briefSeeder', book);
  const fallback = buildBriefSeed(book.creativeBrief, chapterCount);
  const userPrompt = buildBriefSeederUserPrompt(book, chapterCount);

  try {
    const raw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      userPrompt,
      agent.temperature,
      true,
      agent.name,
      undefined,
      agent.maxTokens,
      agentCallRoute(agent.id, book),
      book.id
    );
    const parsed = BriefSeedResultSchema.parse(JSON.parse(cleanJsonString(raw)));
    return {
      chapters: parsed.chapters.map((ch, idx) => ({
        title: normalizeChapterTitle(ch.title, `Глава ${idx + 1}`),
        plan: ch.plan || '',
      })),
      plotLines: parsed.plotLines,
      characters: parsed.characters,
      locations: parsed.locations,
    };
  } catch (err: unknown) {
    if (isUserAbort(errorMessage(err, ''))) throw err;
    console.warn('Сеятель из брифа: не удалось уточнить структуру, беру детерминированный сид', err);
    return fallback;
  }
}

/**
 * Мета-агент «Проработчик замысла»: продумывает идею книги через API и
 * возвращает текст строго по меткам контракта замысла.
 *
 * user-часть собирается тем же `buildBriefIdeaPrompt`, что и промпт для
 * внешнего чата (с подстановкой `{{briefContract}}`), поэтому API и чат дают
 * один и тот же разбираемый результат. Ошибка не глушится: мастер показывает
 * её инлайном, а отмена пользователем пробрасывается как есть.
 */
export async function runIdeaDeveloper(
  book: Book,
  context: BriefIdeaPromptContext,
  onToken?: TokenHandler
): Promise<string> {
  const agent = getEffectiveAgentConfig('ideaDeveloper', book);
  const template = useSettingsStore.getState().briefPromptTemplate ?? undefined;
  const userPrompt = buildBriefIdeaPrompt(context, template);

  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    userPrompt,
    agent.temperature,
    false,
    agent.name,
    onToken,
    agent.maxTokens,
    agentCallRoute(agent.id, book),
    book.id
  );
  return raw.trim();
}
/* Саммари произведения (иерархический саммаризатор)                   */
/* ------------------------------------------------------------------ */

/** Результат полировки саммари: тело + заметки о стилистике. */
export interface WorkSummarizerResult {
  body: string;
  styleNotes: string;
  /** Тело действительно полировано ИИ, а не взято из детерминированного драфта. */
  ai: boolean;
}

/** Контекст саммаризатора: шапка произведения + черновая сводка. */
function buildWorkSummarizerUserPrompt(book: Book, draft: WorkSummary): string {
  const { header } = draft;
  const lines: string[] = [
    '[ШАПКА ПРОИЗВЕДЕНИЯ]',
    `Название: «${header.title}»`,
    `Жанр: ${book.genre || '—'}`,
  ];
  if (header.genres.length > 0) lines.push(`Жанры: ${header.genres.join(', ')}`);
  if (header.audience) lines.push(`Целевая аудитория: ${header.audience}`);
  if (header.authors.length > 0) {
    lines.push(`Манера: ${header.authors.map(a => `«${a.name}»`).join(', ')}`);
  }
  if (header.tone) lines.push(`Тон: ${header.tone}`);
  lines.push(
    `Объём: глав ${header.chapterCount} (написано ${header.writtenChapters}), слов ${header.totalWords}`
  );
  if (book.synopsis?.trim()) lines.push(`Синопсис: ${book.synopsis.trim()}`);

  lines.push('');
  lines.push('[ЧЕРНОВАЯ СВОДКА]');
  lines.push(draft.body.trim());

  lines.push('');
  lines.push(
    'Сожми сводку в связный пересказ произведения и сформулируй заметки о стилистике. Верни JSON строго указанного формата.'
  );
  return lines.join('\n');
}

/**
 * Мета-агент «Саммаризатор произведения»: полирует детерминированную сводку
 * (арки + не свёрнутые главы) и добавляет заметки о стилистике.
 *
 * ИИ — аддитивное улучшение: при выключенной настройке `summaryLlm`, внешнем
 * канале книги, недоступном ключе или ошибке возвращается драфт как есть
 * (`ai: false`), поэтому кнопка «Улучшить ИИ» всегда даёт результат.
 */
export async function runWorkSummarizer(
  book: Book,
  draft: WorkSummary,
  onToken?: TokenHandler,
  /** Явная модель вызова — повтор пробы отладки с выбранной моделью. */
  route?: StageModelRoute
): Promise<WorkSummarizerResult> {
  const fallback: WorkSummarizerResult = {
    body: draft.body,
    styleNotes: draft.styleNotes || '',
    ai: false,
  };

  const { summaryLlm } = useSettingsStore.getState();
  if (!summaryLlm || !finaleLlmAllowed(book) || !draft.body.trim()) return fallback;

  const agent = getEffectiveAgentConfig('workSummarizer', book);
  const userPrompt = buildWorkSummarizerUserPrompt(book, draft);

  try {
    const raw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      userPrompt,
      agent.temperature,
      true,
      agent.name,
      onToken,
      agent.maxTokens,
      route ? resolveCallRoute({ primary: route, fallback: null }) : agentCallRoute(agent.id, book),
      book.id
    );
    const parsed = WorkSummaryResultSchema.parse(JSON.parse(cleanJsonString(raw)));
    const body = (parsed.body || '').trim();
    const styleNotes = (parsed.styleNotes || '').trim();
    // Пустое тело не затирает драфт: без него сводка потеряла бы содержание.
    return {
      body: body || draft.body,
      styleNotes: styleNotes || fallback.styleNotes,
      ai: body.length > 0,
    };
  } catch (err: unknown) {
    if (isUserAbort(errorMessage(err, ''))) throw err;
    console.warn(
      'Саммаризатор произведения: ИИ-полировка недоступна, показываю детерминированную сводку',
      err
    );
    return fallback;
  }
}

/**
 * Промпты саммаризатора произведения для ручного выполнения во внешнем чате:
 * тот же системный промпт и та же пользовательская часть, что уходят в API
 * (`runWorkSummarizer`), поэтому API и чат дают сопоставимый результат.
 */
export function buildWorkSummaryExternalPrompt(
  book: Book,
  draft: WorkSummary
): {
  agentId: string;
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
  responseFormat: 'json';
} {
  const agent = getEffectiveAgentConfig('workSummarizer', book);
  return {
    agentId: 'workSummarizer',
    agentName: agent.name,
    systemPrompt: resolveAgentSystemPrompt(agent, book),
    userPrompt: applyPromptVariables(
      buildWorkSummarizerUserPrompt(book, draft),
      resolvePromptVariables(book)
    ),
    responseFormat: 'json',
  };
}
