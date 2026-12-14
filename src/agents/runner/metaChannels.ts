/**
 * Канал «внешний чат» для служебных агентов: Сеятель из брифа и Адаптер
 * промптов.
 *
 * Служебные агенты не этапы пайплайна, но выполняются теми же двумя способами:
 * через API-провайдера (`runBriefSeeder`, `runPromptAdapter`) или вручную в
 * чате. Раньше второго канала не было, и без ключа оставался только
 * детерминированный сид — с заметно более грубой структурой.
 *
 * Шов такой же, как у внешнего этапа (`externalStage`): **чистые** билдеры
 * промпта и **чистые** парсеры ответа. Никакого React и никаких обращений к
 * стору книги: интерфейс только выбирает канал, копирует промпт и вставляет
 * ответ. Разбор обязан идти теми же схемами и фильтрами, что API-путь
 * (`BriefSeedResultSchema`, `PromptAdapterResultSchema`,
 * `filterAdaptedPrompts`) — иначе «одинаковый результат» двух каналов был бы
 * обещанием, а не свойством.
 */
import type { Book } from '../../types/book';
import type { AgentConfig } from '../../types/agent';
import type { BriefSeed } from '../../utils/briefSeed';
import { buildExternalPrompt } from '../../utils/externalPrompt';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat } from '../../data/externalChats';
import { extractJsonObject } from '../../utils/jsonExtract';
import { normalizeChapterTitle } from '../../utils/chapterTitle';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { BriefSeedResultSchema, PromptAdapterResultSchema } from '../schemas';
import { parseCollectionOutline, type CollectionStoryOutline } from '../collectionOutlineSchema';
import { normalizeChaptersPerStory, normalizeStoryCount } from '../../utils/collectionDefaults';
import { cleanGeneratedProse } from '../../utils/proseCleaner';
import {
  buildSeriesCanonPrompt,
  buildSeriesPlanPrompt,
  buildSeriesSourceDigest,
} from '../../utils/bookSeries';
import { buildIllustrationArtistUserPrompt } from './illustrationAgent';
import type { ImageSubject } from '../../utils/imageStudio';
import { parseJsonAnswer } from '../jsonStage';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import {
  buildBookArchitectUserPrompt,
  buildBriefGrillUserPrompt,
  buildBriefSeederUserPrompt,
  parseBookOutlineText,
} from './metaAgents';
import type { CreativeBrief } from '../../types/creativeBrief';
import type { BriefDoctorGap } from '../../utils/briefDoctor';
import { buildCollectionArchitectUserPrompt } from './promptBuilders';
import {
  buildPromptAdapterUserPrompt,
  filterAdaptableAgents,
  filterAdaptedPrompts,
  type AdaptedPromptMap,
  type PromptAdapterOptions,
} from './promptAdapter';

/** Готовый промпт служебного агента для внешнего чата (system + user). */
export interface MetaExternalPrompt {
  agentId: string;
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
  /** Обёрнутый промпт «Промпт-мастерской» — его и копирует автор. */
  prompt: string;
}

/** Обёртка промпта тем же шаблоном, что у остальных внешних каналов. */
export function wrapExternalPrompt(
  agentId: string,
  agentName: string,
  systemPrompt: string,
  userPrompt: string,
  chatId: string
): MetaExternalPrompt {
  return {
    agentId,
    agentName,
    systemPrompt,
    userPrompt,
    prompt: buildExternalPrompt(systemPrompt, userPrompt, {
      template: useSettingsStore.getState().getExternalPromptTemplate(chatId, agentId),
      agentName,
      chatName: getExternalChat(chatId).name,
    }),
  };
}

/** Промпт «Сеятеля из брифа» для внешнего чата: тот же user-текст, что у API. */
export function buildBriefSeederExternalPrompt(
  book: Book,
  chapterCount: number,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const agent = getEffectiveAgentConfig('briefSeeder', book);
  return wrapExternalPrompt(
    'briefSeeder',
    agent.name,
    resolveAgentSystemPrompt(agent, book),
    buildBriefSeederUserPrompt(book, chapterCount),
    chatId
  );
}

/**
 * Промпт «Следователя брифа» для внешнего чата: тот же user-текст, что у API.
 * Разбор ответа в интерфейсе идёт `parseBriefGrillQuestions`, поэтому чат и
 * модель дают одинаковую форму вопросов.
 */
export function buildBriefGrillExternalPrompt(
  book: Book,
  brief: CreativeBrief,
  gaps: BriefDoctorGap[],
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const agent = getEffectiveAgentConfig('briefGriller', book);
  return wrapExternalPrompt(
    'briefGriller',
    agent.name,
    resolveAgentSystemPrompt(agent, book),
    buildBriefGrillUserPrompt(book, brief, gaps),
    chatId
  );
}

/**
 * Промпт «Адаптера промптов» для внешнего чата: те же агенты, тот же режим и
 * тот же текст, что уходят в API, — иначе чат ответил бы в другом контракте.
 */
export function buildPromptAdapterExternalPrompt(
  book: Book,
  agents: AgentConfig[],
  options: PromptAdapterOptions = {},
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const agent = getEffectiveAgentConfig('promptAdapter', book);
  return wrapExternalPrompt(
    'promptAdapter',
    agent.name,
    resolveAgentSystemPrompt(agent, book),
    buildPromptAdapterUserPrompt(book, agents, options),
    chatId
  );
}

/**
 * Промпт «Архитектора книги» для внешнего чата: тот же user-текст, что у API
 * (`buildBookArchitectUserPrompt`), поэтому структура из чата и из модели
 * разбирается одним парсером.
 */
export function buildBookArchitectExternalPrompt(
  book: Book,
  chapterCount: number,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const agent = getEffectiveAgentConfig('bookArchitect', book);
  return wrapExternalPrompt(
    'bookArchitect',
    agent.name,
    resolveAgentSystemPrompt(agent, book),
    buildBookArchitectUserPrompt(book, chapterCount),
    chatId
  );
}

/**
 * Промпт «Архитектора сборника» для внешнего чата: у набора свой текст задания
 * (`buildCollectionArchitectUserPrompt`), системный промпт — того же агента.
 */
export function buildCollectionArchitectExternalPrompt(
  book: Book,
  storyCount: number,
  chaptersPerStory: number,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const agent = getEffectiveAgentConfig('bookArchitect', book);
  return wrapExternalPrompt(
    'bookArchitect',
    agent.name,
    resolveAgentSystemPrompt(agent, book),
    buildCollectionArchitectUserPrompt(
      book,
      normalizeStoryCount(storyCount),
      normalizeChaptersPerStory(chaptersPerStory)
    ),
    chatId
  );
}

/** Промпт «канон серии» для внешнего чата: тот же JSON и тот же парсер. */
export function buildSeriesCanonExternalPrompt(
  books: Book[],
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const source = books[0];
  const agent = getEffectiveAgentConfig('bookArchitect', source);
  return wrapExternalPrompt(
    'bookArchitect',
    agent.name,
    resolveAgentSystemPrompt(agent, source),
    buildSeriesCanonPrompt(books),
    chatId
  );
}

/** Промпт иллюстрации для внешнего чата: та же схема ответа, что у API. */
export function buildIllustrationExternalPrompt(
  book: Book,
  subject: ImageSubject,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const agent = getEffectiveAgentConfig('illustrationArtist', book);
  return wrapExternalPrompt(
    'illustrationArtist',
    agent.name,
    resolveAgentSystemPrompt(agent, book),
    buildIllustrationArtistUserPrompt(book, subject),
    chatId
  );
}

/**
 * Промпт плана серии для внешнего чата: тот же user-текст, что у API.
 * Системный промпт — «Архитектора книги», поэтому оба канала дают один JSON.
 */
export function buildSeriesPlanExternalPrompt(
  book: Book,
  options: { volumes: number; chaptersPerVolume: number; authorSheetsPerVolume?: number },
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): MetaExternalPrompt {
  const agent = getEffectiveAgentConfig('bookArchitect', book);
  return wrapExternalPrompt(
    'bookArchitect',
    agent.name,
    resolveAgentSystemPrompt(agent, book),
    buildSeriesPlanPrompt(book, {
      ...options,
      sourceDigest: buildSeriesSourceDigest(book),
    }),
    chatId
  );
}

/** JSON из ответа чата: обёртки и текст вокруг допустимы, мусор — `null`. */
function readJsonAnswer(text: string): unknown | null {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;
  try {
    // Тот же конвейер, что у API-пути: внешний чат и воркер не расходятся.
    return parseJsonAnswer(trimmed);
  } catch {
    return null;
  }
}

/**
 * Разбор ответа «Сеятеля» из чата: та же схема, что у API, и та же
 * нормализация названий глав. `null` — ответ не разобрался (пустой, битый или
 * без единого элемента): применять нечего.
 */
export function parseBriefSeedText(text: string): BriefSeed | null {
  const parsed = readJsonAnswer(text);
  if (!parsed) return null;
  const result = BriefSeedResultSchema.safeParse(parsed);
  if (!result.success) return null;
  const seed: BriefSeed = {
    chapters: result.data.chapters.map((chapter, index) => ({
      title: normalizeChapterTitle(chapter.title, `Глава ${index + 1}`),
      plan: chapter.plan || '',
    })),
    plotLines: result.data.plotLines,
    characters: result.data.characters,
    locations: result.data.locations,
  };
  const total =
    seed.chapters.length + seed.plotLines.length + seed.characters.length + seed.locations.length;
  return total > 0 ? seed : null;
}

/**
 * Разбор структуры книги из ответа чата: тот же разборщик, что у API-пути
 * (`parseBookOutlineText`: JSON, затем нумерованный список). `null` — не
 * разобралось ничего, структуру собирать не из чего (тогда мастер оставит
 * структуру без названий от модели, а не перезапишет её пустотой).
 */
export function parseBookStructureText(
  text: string,
  chapterCount: number
): Array<{ title: string; plan: string }> | null {
  if (!(text || '').trim()) return null;
  const parsed = parseBookOutlineText(text, chapterCount);
  return parsed.length > 0 ? parsed : null;
}

/**
 * Разбор структуры сборника из ответа чата: тот же разборщик, что у
 * «Архитектора сборника» в API (`parseCollectionOutline` с теми же границами
 * рассказов и глав). `null` — не разобралось, останутся заготовки рассказов.
 */
export function parseCollectionStructureText(
  text: string,
  storyCount: number,
  chaptersPerStory: number
): CollectionStoryOutline[] | null {
  if (!(text || '').trim()) return null;
  const stories = normalizeStoryCount(storyCount);
  const chapters = normalizeChaptersPerStory(chaptersPerStory);
  const parsed = parseCollectionOutline(
    extractJsonObject(cleanGeneratedProse(text)),
    { storyCount: stories, chaptersPerStory: chapters }
  );
  return parsed.length > 0 ? parsed : null;
}

/**
 * Разбор ответа Адаптера из чата: та же схема и тот же фильтр усечённых
 * промптов (`filterAdaptedPrompts`), что у API-пути. Пустой объект — ответ не
 * разобрался, применять нечего.
 */
export function parseAdaptedPromptsText(text: string, agents: AgentConfig[]): AdaptedPromptMap {
  const parsed = readJsonAnswer(text);
  if (!parsed) return {};
  const result = PromptAdapterResultSchema.safeParse(parsed);
  if (!result.success) return {};
  return filterAdaptedPrompts(filterAdaptableAgents(agents), result.data);
}
