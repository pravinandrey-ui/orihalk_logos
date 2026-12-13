/**
 * Оценка объёма прогона в токенах — до запуска, по верхней границе.
 *
 * Денег здесь нет и быть не может: стоимость зависит от тарифа провайдера, а
 * приложение считает только токены. Новых формул тоже нет — расчёт идёт через
 * `estimateChapterTokens` (разбивка по этапам), поэтому русская поправка
 * (`estimateWordsToTokens` ×2.4, `estimateTokens` ÷2.2) приезжает сюда из одного
 * места.
 *
 * Раньше прогон считался как «одна глава × N», хотя следующая глава видит
 * хронику предыдущих, память о зачинах и накопленный план. Поэтому теперь
 * оценка **накапливается**: после каждой главы она добавляется в копию книги, и
 * очередная глава считается тем же `estimateChapterTokens` уже с её контекстом.
 * Рост ограничен глубиной контекста из настроек, но внутри прогона он есть, а
 * занижать ожидания автора нельзя. Цифра по-прежнему показывается с «≈»: объём
 * главы и реальная длина хроники плавают, это ориентир, а не обещание.
 */
import type { Book, Chapter, ChapterWordRange, GenerationChannel } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import { assumedChapterText, estimateChapterTokens } from './tokenEstimate';

export interface RunEstimate {
  /** Сколько глав в прогоне. */
  chapters: number;
  /** Токены входа: контекст + задания по всем платным этапам. */
  inputTokens: number;
  /** Токены ответа: проза и JSON-ответы по всем платным этапам. */
  outputTokens: number;
  /**
   * Оценка служебных вызовов на прогон (паспорт главы и запас на компактор).
   * Не «точная цифра»: служебные агенты решают сами, нужен ли вызов, поэтому
   * это верхняя граница, а не обещание.
   */
  serviceTokens: number;
  /** `inputTokens + outputTokens + serviceTokens`. */
  totalTokens: number;
  /** Сколько этапов уходит во внешний чат (их вклад в расход нулевой). */
  freeStages: number;
  /** Сколько вызовов модели ожидается: этапы + служебные. */
  calls: number;
}

/** Верхняя оценка служебных вызовов на одну главу (паспорт + запас на компактор). */
export const SERVICE_TOKENS_PER_CHAPTER = 6_000;

/**
 * Потолок «саммари» оценённой главы в хронике.
 *
 * `contextBuilder` обрезает итог предыдущей главы до 600 знаков, а без саммари
 * берёт первые 300 знаков текста. Синтетическая глава должна дать полный блок
 * хроники, иначе рост контекста окажется заниженным.
 */
const ESTIMATED_SUMMARY_CHARS = 600;
/**
 * Длина «плана» оценённой главы в знаках.
 *
 * План входит в хронику без обрезки и заметно длиннее заголовка: ответ этапа
 * «План» — 750 токенов, для русского текста это примерно 1600 знаков. Короткая
 * заглушка занижала бы рост контекста у архитектора следующей главы.
 */
const ESTIMATED_PLAN_CHARS = 1600;

/** Добавляет в копию книги «уже написанную» главу для оценки следующей. */
function appendEstimatedChapter(book: Book, range: ChapterWordRange): Book {
  const text = assumedChapterText(range);
  const number = (book.chapters[book.chapters.length - 1]?.number ?? 0) + 1;
  const chapter: Chapter = {
    id: `estimate-ch-${number}`,
    number,
    title: `Глава ${number}`,
    plan: text.slice(0, ESTIMATED_PLAN_CHARS),
    content: text,
    summary: text.slice(0, ESTIMATED_SUMMARY_CHARS),
    entitiesChanged: [],
    contentHistory: [],
    wordCount: Math.max(1, Math.round(range.max)),
  };
  return { ...book, chapters: [...book.chapters, chapter] };
}

/**
 * Оценка прогона: сумма по главам с накоплением контекста.
 *
 * `hasKey` решает «бесплатность» этапа в режиме `auto`: без ключа туда уходит
 * внешний чат, и цифра честно уменьшается. Внешний канал целиком даёт нули — в
 * диалоге это подписывается словами, а не нулём без объяснения.
 */
export function estimateRunTokens(
  stages: PipelineStage[],
  book: Book | null | undefined,
  range: ChapterWordRange,
  chapters: number,
  hasKey: boolean,
  channel: GenerationChannel = 'pipeline'
): RunEstimate {
  const count = Math.max(1, Math.floor(chapters) || 1);
  // Все включённые этапы внешние — служебный паспорт тоже остаётся в чате,
  // даже если сам прогон выбран «по пайплайну».
  const allStagesExternal =
    stages.length > 0 &&
    stages
      .filter(stage => stage.enabled)
      .every(stage => (stage.mode ?? 'api') === 'external' || ((stage.mode ?? 'api') === 'auto' && !hasKey));
  let inputTokens = 0;
  let outputTokens = 0;
  let serviceTokens = 0;
  let freeStages = 0;
  let calls = 0;
  // Копия книги растёт только в памяти: библиотечный объект и стор не меняются.
  let currentBook = book ?? null;

  for (let index = 0; index < count; index += 1) {
    const perChapter = estimateChapterTokens(stages, currentBook, range, hasKey);
    inputTokens += perChapter.input;
    outputTokens += perChapter.output;
    freeStages = perChapter.freeStages;
    // Каждый включённый этап — вызов модели (даже внешний: автор потратит на
    // него время), плюс паспорт главы. Это не точное число ретраев, а план.
    calls += perChapter.stages.length + 1;
    // Служебные вызовы идут через API только когда прогон не целиком внешний
    // и есть ключ. В free-режиме паспорт должен остаться в чате.
    if (channel !== 'external' && hasKey && !allStagesExternal) {
      serviceTokens += SERVICE_TOKENS_PER_CHAPTER;
    }
    if (currentBook) currentBook = appendEstimatedChapter(currentBook, range);
  }

  return {
    chapters: count,
    inputTokens,
    outputTokens,
    serviceTokens,
    totalTokens: inputTokens + outputTokens + serviceTokens,
    freeStages,
    calls,
  };
}
