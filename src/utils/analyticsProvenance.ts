/**
 * Сборка меты прогона — единственный шов телеметрии.
 *
 * Почему не в каждом хуке: маршрут модели резолвится в одном месте
 * (`agents/runner/stageRunner.ts` → `resolveCallRoute(resolveStageModelRoute())`).
 * Если бы каждый хук резолвил маршрут сам, появился бы второй источник правды
 * «какая модель отвечала», и он бы разошёлся с фактическим вызовом.
 *
 * Здесь только переиспользование существующих резолверов: маршрут модели, конфиг
 * агента и версия промптов.
 */

import type { Book } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import type { ChapterStageKind, ChapterStageRun, StageRunChannel, StageRunMeta } from '../types/analysis';
import { findEffectiveAgentConfig } from '../agents/runner/config';
import { DEFAULT_PROMPTS_VERSION } from '../agents/prompts/version';
import { PROMPT_SET_VERSIONS } from '../agents/prompts/sets/version';
import { resolvePromptSetId } from '../data/workTypes';
import { useAgentStore } from '../stores/useAgentStore';
import {
  CallRoute,
  CallTarget,
  agentCallRoute,
  resolveCallRoute,
  resolveStageModelRoute,
} from './stageModelRouting';

/** Переопределён ли системный промпт агента книгой/пресетом. */
function hasPromptOverride(book: Book, agentId: string): boolean {
  // Терпимое чтение: провенанс и оценка не должны падать из-за удалённого агента.
  const effective = findEffectiveAgentConfig(agentId, book);
  const base = useAgentStore.getState().getConfig(agentId, resolvePromptSetId(book));
  if (!effective || !base) return false;
  return (effective.systemPrompt || '') !== (base.systemPrompt || '');
}

interface RunMetaOptions {
  /** Уже разрешённый маршрут вызова (stageRunner передаёт свой). */
  route?: CallRoute;
  /**
   * Фактически ответившая цель (например, резерв после сбоя основной). Не
   * задана — провенанс показывает основную цель маршрута.
   */
  target?: CallTarget;
  /** Ответ прозы, вероятно, оборван лимитом токенов модели. */
  truncationSuspected?: boolean;
}

function metaFromRoute(
  book: Book,
  agentId: string,
  route: CallRoute,
  truncationSuspected?: boolean,
  target?: RunMetaOptions['target']
): StageRunMeta {
  // Температура и лимит токенов — свойства агента (не провайдера): именно они
  // уходят в вызов (`runner/call.ts`).
  const agent = findEffectiveAgentConfig(agentId, book);
  const answered = target ?? route.primary;
  // Версия действующего набора, а не только базы: жанровый/collection-набор
  // меняет текст промпта, и провенанс обязан называть именно его.
  const promptSetId = resolvePromptSetId(book);
  const promptVersion = PROMPT_SET_VERSIONS[promptSetId] ?? DEFAULT_PROMPTS_VERSION;
  return {
    provider: answered.provider,
    model: answered.config.model || 'по умолчанию',
    // Тон этапа важнее конфига агента — ровно как в вызове (`stageTemperature`).
    // Иначе провенанс показывал температуру агента, а модель отвечала с другой.
    temperature: route.temperature ?? agent?.temperature,
    maxTokens: agent?.maxTokens,
    promptOverride: hasPromptOverride(book, agentId),
    promptVersion,
    ...(truncationSuspected ? { truncationSuspected: true } : {}),
  };
}

/** Мета прогона этапа пайплайна. */
export function buildStageRunMeta(
  book: Book,
  stage: PipelineStage,
  options: RunMetaOptions = {}
): StageRunMeta {
  const route = options.route ?? resolveCallRoute(resolveStageModelRoute(stage));
  return metaFromRoute(book, stage.agentId, route, options.truncationSuspected, options.target);
}

/**
 * Мета прогона агента напрямую (`runReviser`, `runCritic`, ручной `runWriter`):
 * маршрут берётся тем же резолвером «первого включённого этапа с агентом».
 */
export function buildAgentRunMeta(
  book: Book,
  agentId: string,
  options: RunMetaOptions = {}
): StageRunMeta {
  const route = options.route ?? agentCallRoute(agentId, book);
  return metaFromRoute(book, agentId, route, options.truncationSuspected, options.target);
}

/** Запись прогона агента для `recordStageRun`. */
export function agentRunEntry(
  book: Book,
  agentId: string,
  kind: ChapterStageKind,
  meta: StageRunMeta,
  channel: StageRunChannel = 'api'
): ChapterStageRun {
  return stageRunEntryFromAgent(book, agentId, kind, meta, channel);
}

function stageRunEntryFromAgent(
  book: Book,
  agentId: string,
  kind: ChapterStageKind,
  meta: StageRunMeta,
  channel: StageRunChannel
): ChapterStageRun {
  const agentName = findEffectiveAgentConfig(agentId, book)?.name;
  return {
    agentId,
    ...(agentName ? { agentName } : {}),
    kind,
    channel,
    finishedAt: Date.now(),
    meta,
  };
}

/** Запись прогона этапа пайплайна для `recordStageRun`. */
export function stageRunEntry(
  book: Book,
  stage: PipelineStage,
  meta: StageRunMeta,
  channel: StageRunChannel = 'api'
): ChapterStageRun {
  return stageRunEntryFromAgent(book, stage.agentId, stage.kind, meta, channel);
}
