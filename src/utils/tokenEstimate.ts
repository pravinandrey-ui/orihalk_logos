/**
 * Оценка расхода токенов «на главу» для мастера настройки книги.
 *
 * Считаем каждый платный этап отдельно и честно делим расход на две части:
 *  - `input` — целиком вход этапа: системный промпт (с override и
 *    подставленными переменными) **и** user-промпт, в котором уже лежит
 *    контекст книги, план и текст главы (`estimateStageCost`);
 *  - `output` — ответ модели: проза главы или JSON-дифф/разбор.
 *
 * Повторов в счёте нет: вход не складывается из контекста и задания по
 * отдельности, иначе цифра двоилась и обещала расход вдвое больше реального.
 *
 * Модуль оборачивает `estimateStageCost` (не переписывает его) и остаётся чистой
 * функцией: «бесплатность» этапа (`external`, либо `auto` без ключа) определяется
 * по переданному `hasKey`, а не по состоянию стора — так функцию можно тестировать.
 */
import type { Book, ChapterWordRange } from '../types/book';
import type { PipelineStage, PipelineStageKind } from '../types/pipeline';
import { estimateStageCost } from '../stores/usePipelineStore';
import { estimateWordsToTokens } from './chapterVolume';

/** Оценка одного этапа пайплайна на одну главу. */
interface StageTokenEstimate {
  id: string;
  label: string;
  kind: PipelineStageKind;
  /** Вход этапа: системный промпт + user-промпт (контекст уже внутри него). */
  input: number;
  /** Ответ модели (проза главы или JSON-дифф/разбор). */
  output: number;
  /** `input + output`. */
  total: number;
  /** Этап выполняется бесплатно во внешнем чате — вклад в расход нулевой. */
  free: boolean;
}

export interface ChapterTokenEstimate {
  /** Токены входа на одну главу по всем платным этапам. */
  input: number;
  /** Токены ответа на одну главу. Ноль, если все этапы бесплатны. */
  output: number;
  /** Итог: `input + output`. */
  total: number;
  /** Сколько включённых этапов выполняется бесплатно (внешний чат). */
  freeStages: number;
  /** Разбивка по этапам — её показывает мастер настройки. */
  stages: StageTokenEstimate[];
}

/**
 * Подстановочный текст главы для оценки: верхняя граница её объёма в словах.
 *
 * Живой главы, которую обработают этапы, ещё нет; без подстановки агенты,
 * читающие текст, считались бы по пустой строке. Тот же текст использует
 * `estimateRunTokens`, добавляя «уже написанные» главы в контекст следующих —
 * одна подстановка на обе оценки, чтобы они не разошлись.
 */
export function assumedChapterText(range: ChapterWordRange): string {
  return 'слово '.repeat(Math.max(1, Math.round(range.max)));
}

/**
 * Ответ JSON-агентов: дифф Хранителя мира объёмнее, чем разбор Критика.
 *
 * Это русские JSON-ответы, и они дороже прошлой англоцентричной оценки примерно
 * на 25 % (750 / 1750 / 1000): занижать оценку служебных агентов значит обещать
 * автору меньший расход, чем будет на самом деле. Значения — верхняя граница.
 */
const STAGE_ANSWER_TOKENS: Record<PipelineStageKind, number> = {
  plan: 750,
  prose: 0,
  world: 1750,
  analysis: 1000,
  revision: 0,
};

/** Ответ модели по типу этапа: проза и ревизия отдают текст главы. */
function answerTokens(kind: PipelineStageKind, range: ChapterWordRange): number {
  if (kind === 'prose' || kind === 'revision') return estimateWordsToTokens(range.max);
  return STAGE_ANSWER_TOKENS[kind] ?? 500;
}

/** Этап не тратит наш API: явный внешний режим или `auto` без настроенного ключа. */
function isFreeStage(stage: PipelineStage, hasKey: boolean): boolean {
  const mode = stage.mode ?? 'api';
  if (mode === 'external') return true;
  if (mode === 'auto') return !hasKey;
  return false;
}

/**
 * Оценка расхода на одну главу: разбивка по этапам, итоги «вход / ответ» и
 * подсчёт бесплатных этапов. Оценка верхняя: реальный объём зависит от длины
 * главы и накопленного контекста книги. Рост контекста **между главами прогона**
 * учитывает `estimateRunTokens` (`utils/runEstimate.ts`): он подставляет уже
 * оценённые главы в копию книги и вызывает эту функцию заново.
 */
export function estimateChapterTokens(
  stages: PipelineStage[],
  book: Book | null | undefined,
  chapterWordRange: ChapterWordRange,
  hasKey: boolean
): ChapterTokenEstimate {
  const enabled = stages.filter(stage => stage.enabled);
  // Главы, которую обработают этапы, ещё нет. Без подстановки этапы, читающие
  // текст (Хранитель мира, Критик, редактор), считались бы по пустой главе, и
  // вход занижался бы в разы. Объём подстановки — верхняя граница главы: оценка
  // и задумана верхней.
  const assumedText = assumedChapterText(chapterWordRange);

  let input = 0;
  let output = 0;
  let freeStages = 0;
  const breakdown: StageTokenEstimate[] = [];

  for (const stage of enabled) {
    if (isFreeStage(stage, hasKey)) {
      freeStages += 1;
      breakdown.push({
        id: stage.id,
        label: stage.label,
        kind: stage.kind,
        input: 0,
        output: 0,
        total: 0,
        free: true,
      });
      continue;
    }

    // Один счёт: `estimateStageCost` — это system + user-промпт целиком
    // (контекст книги уже внутри задания). Отдельное прибавление контекста здесь
    // двоило цифру и обещало расход вдвое больше реального.
    const stageInput = estimateStageCost(stage, book, { chapterText: assumedText });
    const stageOutput = answerTokens(stage.kind, chapterWordRange);
    input += stageInput;
    output += stageOutput;
    breakdown.push({
      id: stage.id,
      label: stage.label,
      kind: stage.kind,
      input: stageInput,
      output: stageOutput,
      total: stageInput + stageOutput,
      free: false,
    });
  }

  return { input, output, total: input + output, freeStages, stages: breakdown };
}
