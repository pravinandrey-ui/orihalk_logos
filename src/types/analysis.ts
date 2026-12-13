/**
 * Провенанс прогона и оценки главы — данные раздела «Аналитика».
 *
 * Инвариант «аналитика — слой чтения»: эти типы описывают то, что уже
 * произошло (`run`), и то, что о тексте сказал судья (`analysis`). Ни один
 * из них не запускает вызов API и не правит текст.
 *
 * Почему поля живут в книге, а не отдельным ключом хранилища: прогон и оценки —
 * часть документа произведения. Отдельный ключ потребовал бы двух решений
 * (`KEEP_AS_IS_KEYS` + `collectBackupKeys()`/`NEVER_BACKUP`) и разошёлся бы с
 * бэкапом. `utils/storageKeys.ts` и `utils/workspaceTransfer.ts` поэтому не
 * меняются — это осознанное решение.
 */

import type { LLMProvider } from './api';
import type { ChapterWordRange } from './book';
import type { RevisionChoice, RevisionRemarkBreakdown } from './revision';

/** Вердикт сравнения качества «до/после» (структурно совпадает с `QualityVerdict`). */
export type RevisionVerdict = 'better' | 'parity' | 'worse';

/** Тип этапа, к которому относится запись прогона. */
export type ChapterStageKind = 'plan' | 'prose' | 'world' | 'analysis' | 'revision';

/** Канал, которым этап был выполнен. */
export type StageRunChannel = 'api' | 'external';

/**
 * Условия прогона этапа: провайдер, модель, лимиты и версия промпта.
 *
 * Собирается внутри `agents/runner/stageRunner.ts` из уже разрешённого маршрута
 * (`resolveCallRoute`) — второго источника правды «какая модель отвечала» нет.
 */
export interface StageRunMeta {
  provider: LLMProvider | string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  /** Системный промпт этапа переопределён книгой или пресетом. */
  promptOverride: boolean;
  /** Версия действующего набора промптов на момент прогона (не только базы). */
  promptVersion: number;
  /**
   * Ответ прозы, вероятно, оборван лимитом токенов модели.
   *
   * Только реальный признак обрезки ответа (`StageOutput.kind === 'prose'`).
   * Флаг журнала API (`ApiCallRecord.responseTruncated`) здесь не используется:
   * он означает обрезку **хранимой записи**, а не факт о генерации.
   */
  truncationSuspected?: boolean;
}

/** Один этап прогона: агент, канал, мета и время завершения. */
export interface ChapterStageRun {
  agentId: string;
  agentName?: string;
  kind: ChapterStageKind;
  channel: StageRunChannel;
  finishedAt: number;
  meta: StageRunMeta;
}

/** Итог ревизии: оценки «до/после», вердикт гейта и выбор автора (A/B/C). */
export interface ChapterRevisionOutcome {
  before?: number;
  after?: number;
  verdict: RevisionVerdict;
  at: number;
  /**
   * Что выбрал автор: `original` — отказ, `revision` — принята целиком,
   * `selected` — только отмеченные патчи. Старые записи поля не имеют: это
   * «решение не зафиксировано», а не отдельный вердикт.
   */
  choice?: RevisionChoice;
  /** Сколько патчей предложено и сколько реально применено (вариант C). */
  patches?: { total: number; applied: number };
  /**
   * Полезность замечаний по агентам: предложено и принято. Копится в том же
   * провенансе главы, что и «до/после», поэтому второго хранилища нет.
   */
  remarks?: RevisionRemarkBreakdown;
}

/**
 * Провенанс прогона главы.
 *
 * `textUpdatedAt` — версия текста (`Chapter.contentUpdatedAt`), с которой прогон
 * начался. По нему `updateChapterContent` решает, порождён ли новый текст этим
 * прогоном (промоушен `pendingRun` → `run`) или это ручная правка.
 */
interface ChapterStageRunRecord {
  textUpdatedAt?: number;
  stages: ChapterStageRun[];
  /** Отпечаток стиля на старте прогона (`utils/styleFingerprint.ts`). */
  styleFingerprint?: string;
  /** Целевой объём главы на старте прогона. */
  wordRange?: ChapterWordRange;
  /** id пайплайна, которым писался текст. */
  pipelineId?: string;
  revision?: ChapterRevisionOutcome;
}

/** Имя из плана: провенанс прогона главы. */
export type ChapterRunInfo = ChapterStageRunRecord;

/**
 * Оценка главы одним LLM-судьёй (Критик), все метрики — 0..100.
 *
 * Не путать `emotional` (оценка воздействия критиком, 0..100) с
 * `Chapter.emotionalScore` (−5…+5, провенанс накала: на нём строится арка).
 */
export interface ChapterAnalysis {
  composite: number;
  pacing: number;
  dialogue: number;
  emotional: number;
  at: number;
  agentId: string;
}

/** Уровень достоверности причины: измерение, вывод или догадка. */
export type IssueCertainty = 'fact' | 'likely' | 'low-data';
