/**
 * Мета-агент «Идея книги» — кнопка «Придумать с ИИ» в мастере настройки.
 *
 * Вынесен из `metaAgents.ts` отдельным файлом: у идеи свой вход (пожелание
 * автора), свой ответ (нормализованное значение мастера) и два канала, которые
 * обязаны совпадать. Здесь живёт только сборка промпта и разбор ответа —
 * согласованность наводит `utils/bookIdea.ts`.
 */

import { Book, BookKind } from '../../types/book';
import { AUDIENCE_AGE_OPTIONS, CONTENT_WARNING_TAGS } from '../../data/audienceOptions';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat } from '../../data/externalChats';
import { buildExternalPrompt } from '../../utils/externalPrompt';
import { parseJsonFromLLM } from '../../utils/jsonExtract';
import {
  CHAPTER_WORD_MAX,
  CHAPTER_WORD_MIN,
  MIN_BOOK_CHAPTERS_FOR_STRUCTURE,
} from '../../utils/chapterVolume';
import {
  COLLECTION_CHAPTERS_PER_STORY_MAX,
  COLLECTION_CHAPTERS_PER_STORY_MIN,
  COLLECTION_STORY_MAX,
  COLLECTION_STORY_MIN,
} from '../../utils/collectionLimits';
import { workTypeProfile } from '../../data/workTypes';
import {
  emptyBookIdea,
  normalizeBookIdea,
  type BookIdeaNormalization,
} from '../../utils/bookIdea';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { BookIdeaResultSchema } from '../schemas';

import { callWithFallback } from './call';
import { agentCallRoute } from '../../utils/stageModelRouting';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import type { TokenHandler } from './context';


/** Вход «Придумать с ИИ»: пожелание автора и рамка уже выбранного. */
export interface BookIdeaInput {
  /** Свободный запрос автора («мрачное городское фэнтези про архивариуса…»). */
  request: string;
  /** Что автор уже выбрал в мастере: идея не должна этому противоречить. */
  current?: { title?: string; genres?: string[]; kind?: BookKind };
  /**
   * Эффективные жанры Библиотеки: тот же список уходит в промпт и служит
   * фильтром при нормализации ответа. Пустой — жанры только канонизируются.
   */
  knownGenres?: string[];
}

/** Подписи типов для задания: модель получает тип словами, а не id профиля. */
const KIND_LABELS: Record<BookKind, string> = {
  book: 'книга',
  story: 'рассказ',
  collection: 'сборник',
};

/** Порядок строк блока объёма: книга → рассказ → сборник, как в мастере. */
const VOLUME_KIND_ORDER: BookKind[] = ['book', 'story', 'collection'];

/** Подписи строк объёма — в начале строки, поэтому с заглавной буквы. */
const KIND_LINE_LABELS: Record<BookKind, string> = {
  book: 'Книга',
  story: 'Рассказ',
  collection: 'Сборник',
};

/**
 * User-промпт для обоих каналов: фактические списки жанров, возрастных
 * категорий, тегов предупреждений и границ объёма. Один билдер — один текст,
 * поэтому API и внешний чат не могут разойтись в требованиях.
 *
 * Границы и ориентиры объёма считаются из профиля типа произведения
 * (`data/workTypes.ts`) и `chapterVolume.ts`: системный промпт называет только
 * направление («романная глава» / «короткая форма»), а числа приходят отсюда —
 * поэтому они не расходятся с проверкой ответа в `utils/bookIdea.ts`.
 */
export function buildBookIdeaUserPrompt(input: BookIdeaInput): string {
  const kind: BookKind = input.current?.kind ?? 'book';
  const lines: string[] = ['[ЗАПРОС АВТОРА]'];
  lines.push(input.request.trim() || 'Пожеланий нет — придумай идею сам.');

  const title = input.current?.title?.trim() ?? '';
  const currentGenres = input.current?.genres ?? [];
  lines.push('');
  lines.push('[ТЕКУЩИЕ ЗНАЧЕНИЯ МАСТЕРА]');
  lines.push(`Название: ${title || 'не задано'}`);
  lines.push(`Жанры: ${currentGenres.length > 0 ? currentGenres.join(', ') : 'не заданы'}`);
  lines.push(`Тип: ${KIND_LABELS[kind]}`);
  if (title || currentGenres.length > 0) {
    lines.push('Не противоречь этим значениям: считай их рамкой, а не черновиком.');
  }

  // Имя профиля стиля — название книги: автор получает «своего автора» в
  // Библиотеке под именем своей истории, а не безымянный пресет.
  lines.push('');
  lines.push('[ИМЯ СТИЛЯ]');
  lines.push(
    title
      ? `Имя профиля стиля — название книги: «${title}». Отдельного имени не придумывай.`
      : 'Имя профиля стиля будет взято из названия книги — придумай название выразительным.'
  );

  lines.push('');
  lines.push('[ДОСТУПНЫЕ ЖАНРЫ]');
  lines.push(
    input.knownGenres && input.knownGenres.length > 0
      ? input.knownGenres.join('; ')
      : 'Список недоступен — используй общепринятые названия жанров.'
  );

  lines.push('');
  lines.push('[ВОЗРАСТНЫЕ КАТЕГОРИИ]');
  lines.push(AUDIENCE_AGE_OPTIONS.map(option => `${option.value} — ${option.label}`).join('; '));

  lines.push('');
  lines.push('[КОНТЕНТ-ПРЕДУПРЕЖДЕНИЯ]');
  lines.push(CONTENT_WARNING_TAGS.join('; '));

  // Одна строка на тип: «главы + ориентир главы» читаются как один факт, а не
  // как три разных требования (границы, ориентиры, значения полей). Числа —
  // только из профиля типа и `chapterVolume`.
  lines.push('');
  lines.push('[ГРАНИЦЫ ОБЪЁМА]');
  lines.push(`Тип идеи: ${KIND_LABELS[kind]}.`);
  for (const kindId of VOLUME_KIND_ORDER) {
    const profile = workTypeProfile(kindId);
    const range = profile.defaults.chapterWordRange;
    // Сборник считает не «главы вообще», а рассказы: минимум глав — произведение
    // нижних границ рассказа и его глав, и модель обязана видеть обе ручки.
    const minChapters =
      kindId === 'book'
        ? MIN_BOOK_CHAPTERS_FOR_STRUCTURE
        : kindId === 'collection'
          ? COLLECTION_STORY_MIN * COLLECTION_CHAPTERS_PER_STORY_MIN
          : 1;
    const stories =
      kindId === 'collection'
        ? ` (рассказов — от ${COLLECTION_STORY_MIN} до ${COLLECTION_STORY_MAX}, ` +
          `глав в рассказе — от ${COLLECTION_CHAPTERS_PER_STORY_MIN} до ${COLLECTION_CHAPTERS_PER_STORY_MAX})`
        : '';
    lines.push(
      `${KIND_LINE_LABELS[kindId]}: ${minChapters}–${profile.perKindLimits.maxChapters} глав${stories}, ` +
        `ориентир главы — ${range.min}–${range.max} слов.`
    );
  }
  lines.push(
    `Жёсткие границы объёма главы в приложении: ${CHAPTER_WORD_MIN}–${CHAPTER_WORD_MAX} слов.`
  );
  lines.push(
    'Держи число глав и объём главы внутри границ своего типа и согласуй их с ориентиром, а не с верхним пределом.'
  );
  lines.push('chapterWordMin и chapterWordMax — нижняя и верхняя граница ориентира своего типа.');

  lines.push('');
  lines.push('Верни JSON строго указанного формата.');
  return lines.join('\n');
}

/**
 * Разбор ответа модели — общий для API и внешнего чата: извлечение JSON,
 * терпимая схема и нормализация согласованности. Никогда не бросает: битый
 * ответ даёт пустое значение с предупреждением, чтобы диалог показал причину.
 */
export function parseBookIdeaText(input: string, knownGenres?: string[]): BookIdeaNormalization {
  const text = (input || '').trim();
  if (!text) {
    return { value: emptyBookIdea(), fixes: [], warnings: ['Ответ пуст — модель ничего не вернула.'] };
  }
  let parsed: unknown;
  try {
    parsed = parseJsonFromLLM(text);
  } catch {
    return {
      value: emptyBookIdea(),
      fixes: [],
      warnings: ['Не удалось разобрать ответ модели как JSON — пришлите его целиком.'],
    };
  }
  const result = BookIdeaResultSchema.safeParse(parsed);
  return normalizeBookIdea(result.success ? result.data : parsed, { knownGenres });
}

/**
 * Мета-агент «Идея книги» через API: возвращает нормализованную идею.
 * Ошибка не глушится — диалог показывает её инлайном и не подменяет значения.
 */
export async function runBookIdeaInventor(
  input: BookIdeaInput,
  book: Book,
  onToken?: TokenHandler
): Promise<BookIdeaNormalization> {
  const agent = getEffectiveAgentConfig('bookIdeaInventor', book);
  const raw = await callWithFallback(
    resolveAgentSystemPrompt(agent, book),
    buildBookIdeaUserPrompt(input),
    agent.temperature,
    true,
    agent.name,
    onToken,
    agent.maxTokens,
    agentCallRoute(agent.id, book),
    book.id
  );
  return parseBookIdeaText(raw, input.knownGenres);
}

/**
 * Тот же промпт для внешнего чата: system + user обёрнуты шаблоном
 * «Промпт-мастерской» (`getExternalPromptTemplate`), per-agent — без нового
 * ключа хранения. Паритет каналов держится на одном `buildBookIdeaUserPrompt`.
 */
export function buildBookIdeaExternalPrompt(
  input: BookIdeaInput,
  book: Book,
  chatId: string = DEFAULT_EXTERNAL_CHAT_ID
): {
  agentId: string;
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
  prompt: string;
} {
  const agent = getEffectiveAgentConfig('bookIdeaInventor', book);
  const systemPrompt = resolveAgentSystemPrompt(agent, book);
  const userPrompt = buildBookIdeaUserPrompt(input);
  return {
    agentId: 'bookIdeaInventor',
    agentName: agent.name,
    systemPrompt,
    userPrompt,
    prompt: buildExternalPrompt(systemPrompt, userPrompt, {
      template: useSettingsStore.getState().getExternalPromptTemplate(chatId, 'bookIdeaInventor'),
      agentName: agent.name,
      chatName: getExternalChat(chatId).name,
    }),
  };
}

/* ------------------------------------------------------------------ */