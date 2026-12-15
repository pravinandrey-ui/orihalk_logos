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
import { normalizeScenePlan } from '../../utils/scenePlan';
import { deriveDefaultActs, normalizeBookActs } from '../../utils/storyContract';
import type { ScenePlan } from '../../types/scenePlan';
import type { BookAct } from '../../types/plotLine';
import { buildCreativeBriefContext } from '../../types/creativeBrief';
import type { CreativeBrief } from '../../types/creativeBrief';
import { BriefIdeaPromptContext, buildBriefIdeaPrompt } from '../../utils/externalPrompt';
import { BriefSeed, buildBriefSeed, mergeBriefSeedPlotLines } from '../../utils/briefSeed';
import { BriefSeedResultSchema, BriefGrillResultSchema, WorkSummaryResultSchema } from '../schemas';
import {
  buildSeriesCanonPrompt,
  buildSeriesPlanPrompt,
  buildSeriesSourceDigest,
  parseSeriesCanonSuggestion,
  parseSeriesPlan,
  type SeriesCanonSuggestion,
  type SeriesPlan,
} from '../../utils/bookSeries';
import type { BriefDoctorGap } from '../../utils/briefDoctor';
import { getGenreCraftProfileForBook } from '../../data/genreCraft';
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
export interface BookArchitectChapter {
  title: string;
  plan: string;
  scenePlan?: ScenePlan;
}

/**
 * Структура от архитектора: главы и карта актов. Массив совместим со старым
 * контрактом (`fitOutlineToCount` ждёт список глав), поэтому `acts` висит на
 * нём необъявленным свойством и не попадает в JSON-сериализацию массива.
 */
export interface BookOutlineParseResult {
  chapters: BookArchitectChapter[];
  acts: BookAct[];
}

export type BookArchitectOutline = BookArchitectChapter[] & { acts: BookAct[] };

function attachActs(
  chapters: BookArchitectChapter[],
  acts: BookAct[]
): BookArchitectOutline {
  const result = chapters as BookArchitectOutline;
  Object.defineProperty(result, 'acts', {
    value: acts,
    enumerable: false,
    configurable: true,
    writable: false,
  });
  return result;
}

/** Полный разбор ответа архитектора: главы + валидированная карта актов. */
export function parseBookOutlineResult(raw: string, max: number): BookOutlineParseResult {
  const cleaned = extractJsonObject(cleanGeneratedProse(raw));
  try {
    const parsed = JSON.parse(cleaned);
    const arr = Array.isArray(parsed) ? parsed : parsed?.chapters;
    if (Array.isArray(arr) && arr.length > 0) {
      const result = arr
        .map((raw, i: number) => {
          const item = asRecord(raw);
          // Карточка сцены приходит вместе с планом: нормализуем все поля
          // контракта, а не только blend-тройку, чтобы новые поля не терялись.
          const scenePlan = normalizeScenePlan(raw as never);
          return {
            // Тот же нормализатор, что и у ручного ввода: 3–7 слов, без хвостов.
            title: normalizeChapterTitle(asString(item?.title), `Глава ${i + 1}`),
            plan: asString(item?.plan).trim(),
            ...(scenePlan ? { scenePlan } : {}),
          };
        })
        .filter(item => item.title || item.plan)
        .slice(0, max);
      if (result.length > 0) {
        const rawActs = !Array.isArray(parsed) && parsed ? (parsed as Record<string, unknown>).acts : undefined;
        const normalized = normalizeBookActs(rawActs, result.length);
        return {
          chapters: result,
          acts: normalized.length > 0 ? normalized : deriveDefaultActs(result.length),
        };
      }
    }
  } catch {
    /* переходим к текстовому разбору ниже */
  }

  // Резервный разбор нумерованного/маркированного списка.
  const result: BookArchitectChapter[] = [];
  for (const line of cleanGeneratedProse(raw).split('\n')) {
    const trimmed = line.trim();
    const match = trimmed.match(/^(?:Глава\s*)?(\d+)[.):\s-]+(.+)$/i);
    if (!match) continue;
    const body = match[2].trim();
    const [maybeTitle] = body.split(/\s[—–-]\s|:\s/);
    const title = normalizeChapterTitle(maybeTitle, `Глава ${match[1]}`);
    result.push({ title, plan: body });
  }
  const chapters = result.slice(0, max);
  return { chapters, acts: deriveDefaultActs(chapters.length) };
}

/**
 * Разбор ответа «Архитектора книги» — один для API и внешнего чата.
 *
 * Сначала JSON (обёртки вокруг допустимы), затем резервный разбор нумерованного
 * списка: чат-ответы часто приходят текстом, и терять из-за этого всю структуру
 * было бы хуже, чем принять список без планов. Возвращает массив глав (старый
 * контракт) с необъявленным свойством `acts`; для явной пары используйте
 * `parseBookOutlineResult`.
 */
export function parseBookOutlineText(raw: string, max: number): BookArchitectOutline {
  const { chapters, acts } = parseBookOutlineResult(raw, max);
  return attachActs(chapters, acts);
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
  return `${context}\n\n---\n[ОБЩИЙ ЗАМЫСЕЛ КНИГИ]\nНазвание: ${book.title}\nЖанр: ${book.genre}\nСинопсис: ${book.synopsis || 'не задан'}${audience ? `\n${audience}` : ''}\n\nСпланируй структуру книги ровно из ${chapterCount} глав и карту актов. Верни JSON с chapters и acts согласно формату.${briefContext}`;
}

export async function runBookArchitect(
  book: Book,
  chapterCount: number,
  onToken?: TokenHandler
): Promise<BookArchitectOutline> {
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
 * API-канал плана серии: тот же промпт и тот же парсер, что у внешнего чата.
 *
 * Системный промпт берём у «Архитектора книги»: он уже отвечает за структуру и
 * редактируется в «Детали → Агенты». Отдельный агент-дубль не нужен — план
 * серии отличается только заданием, а не ролью.
 */
export async function runSeriesPlan(
  book: Book,
  options: {
    volumes: number;
    chaptersPerVolume: number;
    authorSheetsPerVolume?: number;
  },
  onToken?: TokenHandler
): Promise<SeriesPlan | null> {
  const agent = getEffectiveAgentConfig('bookArchitect', book);
  const prompt = buildSeriesPlanPrompt(book, {
    ...options,
    sourceDigest: buildSeriesSourceDigest(book),
  });
  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    prompt,
    agent.temperature,
    true,
    agent.name,
    onToken,
    agent.maxTokens,
    agentCallRoute(agent.id, book),
    book.id
  );
  return parseSeriesPlan(raw, `${book.title}: серия`);
}

/**
 * API-канал «канон серии»: предлагает единый набор сущностей для всех томов.
 * Применение — только после предпросмотра в модалке серии.
 */
export async function runSeriesCanon(
  books: Book[],
  onToken?: TokenHandler
): Promise<SeriesCanonSuggestion | null> {
  const source = books[0];
  if (!source) return null;
  const agent = getEffectiveAgentConfig('bookArchitect', source);
  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, source),
    buildSeriesCanonPrompt(books),
    agent.temperature,
    true,
    agent.name,
    onToken,
    agent.maxTokens,
    agentCallRoute(agent.id, source),
    source.id
  );
  return parseSeriesCanonSuggestion(raw);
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
    return mergeBriefSeedPlotLines(
      {
        chapters: parsed.chapters.map((ch, idx) => ({
          title: normalizeChapterTitle(ch.title, `Глава ${idx + 1}`),
          plan: ch.plan || '',
        })),
        plotLines: parsed.plotLines,
        characters: parsed.characters,
        locations: parsed.locations,
      },
      fallback
    );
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

/**
 * User-промпт «Следователя брифа» — один для API и внешнего чата.
 *
 * Модель не ищет пустоты заново: детерминированный доктор уже назвал их. Её
 * работа — превратить поле в конкретный вопрос по этой книге, не придумывая
 * канон. Жанровый профиль — рекомендация, а не список обязательных сцен.
 */
export function buildBriefGrillUserPrompt(
  book: Book,
  brief: CreativeBrief,
  gaps: BriefDoctorGap[]
): string {
  const briefContext = buildCreativeBriefContext(brief, 'full');
  const genre = getGenreCraftProfileForBook(book.genre);
  const lines: string[] = [
    `[КНИГА]\nНазвание: ${book.title}\nЖанр: ${book.genre || 'не задан'}`,
    genre
      ? `[ЖАНРОВАЯ РАМКА — рекомендация]\nОбещание: ${genre.promise}\nТипичные провалы: ${genre.pitfalls.join('; ')}`
      : '',
    briefContext,
    `[ПУСТОТЫ КРАСНОЙ ЗОНЫ]\n${gaps
      .map(gap => `- ${gap.key}: ${gap.label} — ${gap.question}`)
      .join('\n')}`,
    'Задай уточняющие вопросы по этим пустотам. Верни JSON согласно формату.',
  ];
  return lines.filter(Boolean).join('\n\n');
}

/**
 * Строгий разбор ответа «Следователя»: `null`, если ответ битый, пустой или не
 * содержит ни одного известного поля. Так UI отличает «модель не ответила» от
 * «ответа нет, оставляем прежние вопросы» и показывает ошибку.
 */
export function parseBriefGrillQuestionsOrNull(
  raw: string,
  gaps: BriefDoctorGap[]
): BriefDoctorGap[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleanJsonString(raw));
  } catch {
    return null;
  }
  const result = BriefGrillResultSchema.safeParse(parsed);
  if (!result.success) return null;

  const byKey = new Map<string, { question: string; why?: string }>();
  for (const item of result.data.questions) {
    const key = item.field.trim();
    const question = item.question.trim();
    if (!key || !question) continue;
    if (!gaps.some(gap => gap.key === key)) continue;
    byKey.set(key, { question: question.slice(0, 600), why: item.why?.trim() });
  }
  if (byKey.size === 0) return null;

  return gaps.map(gap => {
    const found = byKey.get(gap.key);
    if (!found) return gap;
    return {
      ...gap,
      question: found.question,
      why: found.why ? found.why.slice(0, 400) : gap.why,
    };
  });
}

/**
 * Терпимый разбор ответа «Следователя»: битый/пустой ответ оставляет
 * детерминированные вопросы. Ключи сопоставляются с уже найденными пустотами,
 * неизвестные отбрасываются.
 */
export function parseBriefGrillQuestions(
  raw: string,
  gaps: BriefDoctorGap[]
): BriefDoctorGap[] {
  return parseBriefGrillQuestionsOrNull(raw, gaps) ?? gaps;
}

/**
 * Мета-агент «Следователь брифа»: точечный grill через API.
 *
 * Ошибка не глушится: мастер показывает её инлайном и оставляет
 * детерминированные вопросы. Это opt-in, а не блокирующий шаг.
 */
export async function runBriefGriller(
  book: Book,
  brief: CreativeBrief,
  gaps: BriefDoctorGap[],
  onToken?: TokenHandler
): Promise<BriefDoctorGap[]> {
  const agent = getEffectiveAgentConfig('briefGriller', book);
  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    buildBriefGrillUserPrompt(book, brief, gaps),
    agent.temperature,
    true,
    agent.name,
    onToken,
    agent.maxTokens,
    agentCallRoute(agent.id, book),
    book.id
  );
  return parseBriefGrillQuestions(raw, gaps);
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
