/**
 * Оценка объёма прогона в токенах — до запуска, по верхней границе.
 *
 * Денег здесь нет и быть не может: стоимость зависит от тарифа провайдера, а
 * приложение считает только токены. Новых формул тоже нет — расчёт идёт через
 * `estimateChapterTokens` (разбивка по этапам) × число глав, поэтому русская
 * поправка (`estimateWordsToTokens` ×2.4, `estimateTokens` ÷2.2) приезжает сюда
 * из одного места.
 *
 * Оценка **верхняя**: контекст книги растёт с главами, планы и Библия
 * накапливаются, а число слов в главе плавает. Поэтому цифра всегда показывается
 * с «≈» и подписью «по верхней границе», а не как обещание.
 */
import type { Book, ChapterWordRange } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import { estimateChapterTokens } from './tokenEstimate';

export interface RunEstimate {
  /** Сколько глав в прогоне. */
  chapters: number;
  /** Токены входа: контекст + задания по всем платным этапам. */
  inputTokens: number;
  /** Токены ответа: проза и JSON-ответы по всем платным этапам. */
  outputTokens: number;
  /** `inputTokens + outputTokens`. */
  totalTokens: number;
  /** Сколько этапов уходит во внешний чат (их вклад в расход нулевой). */
  freeStages: number;
}

/**
 * Оценка прогона: одна глава (`estimateChapterTokens`) × число глав.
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
  hasKey: boolean
): RunEstimate {
  const count = Math.max(1, Math.floor(chapters) || 1);
  const perChapter = estimateChapterTokens(stages, book, range, hasKey);
  const inputTokens = perChapter.input * count;
  const outputTokens = perChapter.output * count;
  return {
    chapters: count,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    freeStages: perChapter.freeStages,
  };
}
