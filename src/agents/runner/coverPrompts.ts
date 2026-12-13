/**
 * Служебный агент «Художник обложки» (`coverArtist`).
 *
 * Задача агента — **заказ**, а не картинка: приложение не генерирует
 * изображения, оно собирает промпт для внешнего генератора по данным книги
 * (метаданные, мир, стиль, финал) и текст, который ляжет на обложку. Поэтому
 * рядом с API-веткой живёт `buildCoverPromptFallback`: кнопка «Собрать промпт»
 * работает и без ключа, и без сети.
 *
 * Канал не выбирается здесь: его решает `agentCallRoute` (модель этапа), а
 * дефолт «Канал по умолчанию» читает `resolveMetaChannel` внутри вызова — как у
 * остальных служебных агентов. Цифр объёма в system нет — они приезжают блоками
 * задания.
 */
import type { Book } from '../../types/book';
import { TARGET_AUDIENCE_AGE_LABELS } from '../../types/book';
import type { CoverPromptSuggestion } from '../../types/cover';
import { CoverArtistSchema } from '../schemas';
import { getEffectiveAgentConfig, resolveAgentSystemPrompt } from './config';
import { callWithFallback, cleanJsonString, isUserAbort } from './call';
import { agentCallRoute } from '../../utils/stageModelRouting';
import { errorMessage } from '../../utils/jsonValue';
import { reportError } from '../../utils/errorReporter';

/** Маркер агента в промптах и статистике — один на всех. */
const COVER_ARTIST_AGENT_ID = 'coverArtist';

/** Короткая сводка книги для задания: только то, что нужно для кадра. */
function bookFacts(book: Book): string {
  const facts: string[] = [
    `Название: «${book.title}»`,
    `Жанр: ${book.genre?.trim() || 'не задан'}`,
    `Логлайн: ${book.synopsis?.trim() || 'не задан'}`,
  ];
  if (book.targetAudience?.age) {
    facts.push(`Аудитория: ${TARGET_AUDIENCE_AGE_LABELS[book.targetAudience.age]}`);
  }
  if (book.targetAudience?.readerExpectation) {
    facts.push(`Читатель ждёт: ${book.targetAudience.readerExpectation}`);
  }
  const genres = book.styleConfig?.selectedGenres?.slice(0, 4).join(', ');
  if (genres) facts.push(`Жанровые ориентиры стиля: ${genres}`);
  // Ориентир обложки — **название манеры** и её тональность: живых авторов в
  // задании нет, каталог удалён, а имена, введённые пользователем, остаются в его
  // профиле манеры, не в промпте обложки.
  const manner = book.styleConfig?.selectedAuthors?.find(author => author.styleProfile);
  if (manner) {
    const tonality = manner.styleProfile?.style.tonality?.trim();
    facts.push(`Манера: «${manner.authorName}»${tonality ? ` — ${tonality}` : ''}`);
  }
  if (book.styleConfig?.customToneInstructions?.trim()) {
    facts.push(`Тон: ${book.styleConfig.customToneInstructions.trim().slice(0, 200)}`);
  }
  // Подпись автора — данные книги: в API-режиме модель обязана взять имя отсюда,
  // а не придумать. Пустое поле не превращается в строку-заглушку.
  const author = book.cover?.author?.trim();
  if (author) facts.push(`Подпись автора: ${author}`);
  return facts.join('\n');
}

/** Ключевые сущности мира: обложке хватает имён, а не описаний. */
function worldFacts(book: Book, limit = 8): string {
  const { characters, locations, items } = book.entities;
  const names: string[] = [];
  const push = (label: string, values: Array<{ name: string }>) => {
    if (names.length >= limit) return;
    const list = values
      .map(value => value.name?.trim())
      .filter(Boolean)
      .slice(0, limit - names.length);
    if (list.length) names.push(`${label}: ${list.join(', ')}`);
  };
  push('Герои', characters);
  push('Места', locations);
  push('Предметы', items);
  return names.join('\n');
}

/** Тон финала: обложка не должна обещать другую книгу. */
function finaleFacts(book: Book): string {
  // Тон финала — вердикт финализатора: он уже собран по линиям и плану, поэтому
  // обложке достаточно его, без повторного анализа книги.
  const plan = book.finaleConfig?.lastPlan?.verdict?.trim();
  if (plan) return `Вердикт финала: ${plan.slice(0, 400)}`;
  const last = book.chapters.filter(chapter => chapter.content?.trim()).slice(-1)[0];
  return last
    ? `Последняя написанная глава: «${last.title}»`
    : 'Финал ещё не написан — тон задаёт замысел';
}

/** Названия глав: 3–5 штук, чтобы понять настроение, а не пересказ. */
function chapterTitles(book: Book): string {
  const titles = book.chapters
    .map(chapter => chapter.title?.trim())
    .filter((title): title is string => Boolean(title))
    .slice(0, 5);
  return titles.length ? `Главы: ${titles.join(' · ')}` : '';
}

/** User-промпт агента: данные книги блоками. */
export function buildCoverArtistUserPrompt(book: Book): string {
  const blocks = [
    `[КНИГА]\n${bookFacts(book)}`,
    `[МИР]\n${worldFacts(book) || 'Библия пока пуста'}`,
    `[ФИНАЛ]\n${finaleFacts(book)}`,
    chapterTitles(book) ? `[ГЛАВЫ]\n${chapterTitles(book)}` : '',
    `[ЗАДАНИЕ]\nСобери заказ на обложку и верни JSON согласно формату. Текстом обложки считай название книги и подпись автора: подпись автора бери из данных книги, иначе пустая строка. Придумывать имя автора запрещено.`,
  ];
  return blocks.filter(Boolean).join('\n\n');
}

/**
 * Детерминированный промпт без модели: жанр, настроение, палитра и текст.
 *
 * Нужен, чтобы «Собрать промпт» работало всегда: и без ключа API, и офлайн.
 * Это честный шаблон, а не «ИИ-заглушка», и он помечается как `template`.
 */
export function buildCoverPromptFallback(book: Book): CoverPromptSuggestion {
  const genre = book.genre?.trim() || 'современная проза';
  const subject = book.entities.characters[0]?.name?.trim();
  const place = book.entities.locations[0]?.name?.trim();
  const scene = [subject, place].filter(Boolean).join(' · ') || 'главный герой на фоне мира книги';
  const imagePrompt = [
    'book cover illustration',
    `genre: ${genre}`,
    `subject: ${scene}`,
    'cinematic digital painting, dramatic rim lighting, deep shadows, rich color palette',
    'vertical 2:3 composition, single clear focal point, generous negative space at the bottom for the title',
    'high detail, no text, no lettering, no watermark',
  ].join(', ');
  return {
    imagePrompt,
    negativePrompt:
      'text, lettering, watermark, logo, collage, cluttered composition, distorted anatomy, extra limbs, low detail, blurry',
    title: book.title?.trim() || '',
    author: book.cover?.author?.trim() || '',
    // Крючок — авторское решение: по умолчанию строка пустая, а не первый
    // абзац синопсиса.
    tagline: '',
    styleNotes:
      'Шаблон собран по жанру и миру книги. Если нужен точный кадр — запустите сборку промпта агентом: он посмотрит Библию и тон финала.',
  };
}

/** Разбор ответа агента (и API, и внешнего чата): те же поля, та же схема. */
function parseCoverArtistAnswer(raw: string): CoverPromptSuggestion | null {
  try {
    const parsed = CoverArtistSchema.parse(JSON.parse(cleanJsonString(raw)));
    const suggestion: CoverPromptSuggestion = {
      imagePrompt: parsed.imagePrompt.trim(),
      negativePrompt: parsed.negativePrompt.trim(),
      title: parsed.title.trim(),
      author: parsed.author.trim(),
      tagline: parsed.tagline.trim(),
      styleNotes: parsed.styleNotes.trim(),
    };
    // Пустой промпт — не результат: вызывающий возьмёт шаблон, и автор увидит
    // кнопку «вручную», а не пустое поле без объяснений.
    return suggestion.imagePrompt ? suggestion : null;
  } catch {
    return null;
  }
}

/**
 * Запуск агента в API. `null` — запрос не удался или модель ответила пустым
 * промптом: обложка не обязана ломать работу автора.
 */
export async function runCoverArtist(book: Book): Promise<CoverPromptSuggestion | null> {
  const agent = getEffectiveAgentConfig(COVER_ARTIST_AGENT_ID, book);
  try {
    const raw = await callWithFallback(
      resolveAgentSystemPrompt(agent, book),
      buildCoverArtistUserPrompt(book),
      agent.temperature,
      true,
      agent.name,
      undefined,
      agent.maxTokens,
      agentCallRoute(agent.id, book),
      book.id
    );
    return parseCoverArtistAnswer(raw);
  } catch (error) {
    if (isUserAbort(errorMessage(error, ''))) throw error;
    reportError(error, 'cover-artist');
    return null;
  }
}
