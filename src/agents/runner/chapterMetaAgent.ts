/**
 * Служебный агент «Паспорт главы» (`chapterMeta`).
 *
 * Зачем отдельный вызов. Раньше Мастер прозы после последней точки писал
 * служебный блок: название, синопсис, идеи. Это стоило токенов в каждом прогоне,
 * требовало парсера на каждую правку промпта и подмешивало «отчётность» в прозу.
 * Теперь проза — только проза, а паспорт собирает дешёвый запрос по готовому
 * тексту.
 *
 * Канал не выбирается здесь: `chapterMetaChannel` читает решение пользователя
 * (`resolveAgentChannel`), а вызывающий код решает, что делать с внешним каналом.
 */

import { Book, Chapter, type GenerationChannel } from '../../types/book';
import { getAgentSchema } from '../schemaRegistry';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { callWithFallback, cleanJsonString, isUserAbort } from './call';
import { agentCallRoute } from '../../utils/stageModelRouting';
import { resolveMetaChannel } from '../../utils/metaChannel';
import { getRelevantContext } from '../../utils/contextBuilder';
import { resolvePromptVariables } from '../../utils/chapterVolume';
import { normalizeIdeasCount, resolveIdeasCount } from '../../utils/generationPrefs';
import { applyPromptVariables } from '../../utils/promptVariables';
import { errorMessage } from '../../utils/jsonValue';
import { reportError } from '../../utils/errorReporter';
import type { TokenHandler } from './context';

/** Что вернул паспорт главы. Пустые поля не перезаписывают данные главы. */
export interface ChapterMeta {
  title: string;
  summary: string;
  suggestions: string[];
}

/** Маркер агента в промптах и в статистике — один на всех. */
export const CHAPTER_META_AGENT_ID = 'chapterMeta';

/**
 * Разобранный ответ → `ChapterMeta`. Одна функция на оба канала (API и внешний
 * чат): правила «обрезка пустых идей» и «не больше заказанного числа» не могут
 * разойтись между ними.
 */
export function normalizeChapterMeta(
  parsed: { title: string; summary: string; suggestions: string[] },
  ideasCount: number = resolveIdeasCount()
): ChapterMeta {
  return {
    title: parsed.title.trim(),
    summary: parsed.summary.trim(),
    suggestions: parsed.suggestions
      .map(item => item.trim())
      .filter(Boolean)
      .slice(0, normalizeIdeasCount(ideasCount)),
  };
}

/** Разбор сырого ответа модели по зарегистрированной схеме `chapterMeta`. */
function parseChapterMetaJson(raw: string, ideasCount: number): ChapterMeta {
  const schema = getAgentSchema('chapterMeta');
  return normalizeChapterMeta(schema.parse(JSON.parse(cleanJsonString(raw))), ideasCount);
}

/**
 * Канал паспорта главы: `chapterMeta` — служебный агент, у него нет своего этапа,
 * поэтому канал решает настройка «Канал по умолчанию». Тихий API не допускается.
 */
export function chapterMetaChannel(
  book: Book | null | undefined,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  return resolveMetaChannel(book, CHAPTER_META_AGENT_ID, manualChannel);
}

/**
 * User-промпт паспорта: контекст книги (кратко), план и полный текст главы.
 *
 * Библия целиком сюда не идёт: паспорт описывает готовую главу, а не проверяет
 * канон. Полный контекст стоил бы дороже самого запроса и размывал задачу.
 */
export function buildChapterMetaUserPrompt(
  book: Book,
  chapter: Chapter,
  ideasCount: number = resolveIdeasCount()
): string {
  const label = chapter.title?.trim() || `Глава ${chapter.number}`;
  const context = getRelevantContext(book, chapter.number);
  // Число идей — параметр задания, а не «книжная цифра»: в system его нет
  // (кэш префикса), здесь оно уезжает user-блоком.
  const count = normalizeIdeasCount(ideasCount);
  const blocks = [
    `[КОНТЕКСТ]\nНазвание книги: «${book.title}»\nЖанр: ${book.genre || 'не задан'}\nСинопсис: ${
      book.synopsis?.trim() || 'не задан'
    }`,
    context,
    `[ПЛАН ГЛАВЫ]\n${chapter.plan?.trim() || 'план не задан'}`,
    `[ТЕКСТ ГЛАВЫ]\nНомер: ${chapter.number}. Рабочее название: ${label}\n\n${
      chapter.content?.trim() || ''
    }`,
    `[ЗАДАНИЕ]\nСобери паспорт этой главы и верни JSON согласно формату.\nИдей продолжения — ровно ${count}.`,
  ];
  return blocks.filter(Boolean).join('\n\n');
}

/**
 * Запуск паспорта главы в API. Возвращает `null`, если запрос не удался: паспорт —
 * улучшение, а не условие записи прозы, поэтому сбой не ломает главу.
 */
export async function runChapterMeta(
  book: Book,
  chapter: Chapter,
  onToken?: TokenHandler,
  ideasCount: number = resolveIdeasCount()
): Promise<ChapterMeta | null> {
  if (!chapter.content?.trim()) return null;

  const count = normalizeIdeasCount(ideasCount);
  const agent = getEffectiveAgentConfig(CHAPTER_META_AGENT_ID, book);
  try {
    const raw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      buildChapterMetaUserPrompt(book, chapter, count),
      agent.temperature,
      true,
      agent.name,
      onToken,
      agent.maxTokens,
      agentCallRoute(agent.id, book),
      book.id
    );
    return parseChapterMetaJson(raw, count);
  } catch (error) {
    if (isUserAbort(errorMessage(error, ''))) throw error;
    reportError(error, 'chapter-meta');
    return null;
  }
}

/**
 * Промпт паспорта для ручного выполнения во внешнем чате: тот же system и та же
 * пользовательская часть, что уходят в API.
 */
export function buildChapterMetaExternalPrompt(
  book: Book,
  chapter: Chapter,
  ideasCount: number = resolveIdeasCount()
): {
  agentId: string;
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
  responseFormat: 'json';
} {
  const agent = getEffectiveAgentConfig(CHAPTER_META_AGENT_ID, book);
  return {
    agentId: CHAPTER_META_AGENT_ID,
    agentName: agent.name,
    systemPrompt: resolveAgentSystemPrompt(agent, book),
    userPrompt: applyPromptVariables(
      buildChapterMetaUserPrompt(book, chapter, normalizeIdeasCount(ideasCount)),
      resolvePromptVariables(book)
    ),
    responseFormat: 'json',
  };
}

/** Разбор ответа внешнего чата — тот же, что у API-ветки. */
export function parseChapterMetaAnswer(
  raw: string,
  ideasCount: number = resolveIdeasCount()
): ChapterMeta | null {
  try {
    return parseChapterMetaJson(raw, ideasCount);
  } catch {
    return null;
  }
}
