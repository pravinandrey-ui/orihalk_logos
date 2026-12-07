/**
 * Внешний контур: готовый промпт этапа для ручного прогона в стороннем чате.
 *
 * Модуль намеренно тонкий: сборка system/user-промпта живёт в `stagePrompts`,
 * общем для API-пути, чата и оценки стоимости. Здесь только подстановка
 * книжных величин и метаданные диалога.
 */

import { Book } from '../../types/book';
import { PipelineStage } from '../../types/pipeline';
import { resolvePromptVariables } from '../../utils/chapterVolume';
import { applyPromptVariables } from '../../utils/promptVariables';

import {
  buildStageSystemPrompt,
  buildStageUserPrompt,
  resolveStageAgent,
} from './stagePrompts';

/** Полный набор промптов одного внешнего этапа пайплайна. */
export interface ExternalStagePrompt {
  agentId: string;
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
  responseFormat: 'text' | 'json';
}

/**
 * Собирает промпты этапа пайплайна для ручного выполнения во внешнем чате.
 *
 * `critiqueSummary` — сводка «паспорта правок»: без неё ревизия получает
 * нейтральную инструкцию, а не пустой блок замечаний.
 */
export function buildExternalStagePrompt(
  book: Book,
  stage: PipelineStage,
  chapterNumber: number,
  opts: { critiqueSummary?: string; runDirective?: string } = {}
): ExternalStagePrompt {
  const config = resolveStageAgent(stage, book);
  const systemPrompt = buildStageSystemPrompt(book, stage);

  const userPrompt = buildStageUserPrompt(book, stage, chapterNumber, {
    critiqueSummary: opts.critiqueSummary,
    // Паритет каналов: указание на прогон уходит в чат тем же блоком, что и в API.
    runDirective: opts.runDirective,
    systemPrompt,
  });

  return {
    agentId: stage.agentId,
    agentName: config?.name || stage.agentId,
    systemPrompt,
    userPrompt: applyPromptVariables(userPrompt, resolvePromptVariables(book)),
    responseFormat: config?.responseFormat || 'text',
  };
}
