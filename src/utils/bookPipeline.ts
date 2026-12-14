import { Book } from '../types/book';
import { Pipeline, PipelineStage } from '../types/pipeline';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../data/externalChats';
import { stageMode } from './pipelineResolve';

/**
 * id агентов, чьи системные промпты переопределены под книгу.
 *
 * Источник правды — per-book пайплайн: `book.pipeline.stages[].systemPromptOverride`.
 * Свои агенты, которых нет среди этапов пайплайна, «адаптированными» считаться не
 * могут — статус отражает только этапы пайплайна книги.
 */
export function getAdaptedAgentIds(book: Book | null | undefined): Set<string> {
  const ids = new Set<string>();
  const stages = book?.pipeline?.stages;
  if (!stages) return ids;
  for (const stage of stages) {
    if (stage.systemPromptOverride && stage.systemPromptOverride.trim().length > 0) {
      ids.add(stage.agentId);
    }
  }
  return ids;
}

/** Внешний чат этапа: для режима API он не значим и в diff не участвует. */
function effectiveExternalChat(stage: PipelineStage): string | null {
  if (stageMode(stage) === 'api') return null;
  return stage.externalChatId || DEFAULT_EXTERNAL_CHAT_ID;
}

/**
 * Отличается ли пайплайн, собранный мастером, от базового глобального пресета.
 *
 * Сравниваются только per-book настройки этапов: режим, внешний чат, флаг
 * `enabled`, модели, температура, промпт и относительный порядок/состав этапов.
 * Если разницы нет — книге не нужен свой пайплайн, и она остаётся на глобальном
 * пресете (иначе ломается выбор пресетов в конструкторе).
 */
export function hasBookPipelineChanges(stages: PipelineStage[], base: Pipeline): boolean {
  const baseById = new Map(base.stages.map(stage => [stage.id, stage]));

  for (const stage of stages) {
    const baseStage = baseById.get(stage.id);
    // Свой этап (агент вне пресета) пресет описать не может.
    if (!baseStage) return true;
    if (stage.agentId !== baseStage.agentId) return true;
    if (stage.temperature !== baseStage.temperature) return true;
    for (const key of ['model', 'fallbackModel'] as const) {
      if (stage[key]?.provider !== baseStage[key]?.provider || stage[key]?.model !== baseStage[key]?.model) {
        return true;
      }
    }
    if (stage.enabled !== baseStage.enabled) return true;
    if (stageMode(stage) !== stageMode(baseStage)) return true;
    if (effectiveExternalChat(stage) !== effectiveExternalChat(baseStage)) return true;
    if ((stage.systemPromptOverride ?? '').trim() !== (baseStage.systemPromptOverride ?? '').trim()) return true;
  }

  // Относительный порядок общих этапов: перестановка в мастере — тоже разница.
  const baseOrder = base.stages.map(s => s.id).filter(id => stages.some(s => s.id === id));
  const wizardOrder = stages.map(s => s.id).filter(id => baseById.has(id));
  if (baseOrder.join('|') !== wizardOrder.join('|')) return true;

  return false;
}
