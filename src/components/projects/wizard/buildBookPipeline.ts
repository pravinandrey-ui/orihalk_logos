/**
 * Пайплайн книги из настроек мастера — чистая сборка, вынесенная из
 * `SetupWizard`.
 *
 * Одно место решает, какие этапы получает книга и чем они отличаются от
 * глобального пресета: режимы этапов, внешние чаты, свои агенты и промпты,
 * адаптированные под книгу. Мастер только передаёт сюда состояние.
 */
import type { GenerationStepId } from '../../../types/book';
import type {
  Pipeline,
  PipelineStage,
  StageModelRoute,
  StageMode,
} from '../../../types/pipeline';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../../../data/externalChats';
import {
  STEP_TO_DEFAULT_AGENT,
  STEP_TO_ICON,
  STEP_TO_KIND,
  insertBeforeWorld,
} from '../setupWizardConfig';
import { STEP_LABELS } from '../../../data/generationSteps';

interface BuildBookPipelineArgs {
  /** Порядок выбранных шагов («Мир» уже нормализован последним). */
  orderedSteps: GenerationStepId[];
  /** Режим каждого шага: API, внешний чат или авто. */
  stageModes: Record<GenerationStepId, StageMode>;
  /** Выбранный чат для внешних этапов. */
  stageChats: Partial<Record<GenerationStepId, string>>;
  /** Свои (не встроенные) агенты — встают перед «Миром». */
  customStages: PipelineStage[];
  /** Промпты, адаптированные под книгу (API-канал или разобранный из чата). */
  adaptedPrompts?: Record<string, { systemPrompt: string }>;
  /**
   * Маршрут модели **под книгу** (ключ — id шага). Мастер кладёт сюда только
   * отличия от настроек API: совпадение не пишется, иначе книга начала бы жить
   * своей копией глобальных значений и перестала их обновлять.
   */
  stageModels?: Partial<Record<GenerationStepId, { model?: StageModelRoute; fallbackModel?: StageModelRoute }>>;
  /**
   * Температура этапа **под книгу** (ключ — id шага). `undefined` — как у агента;
   * «По жанру» сюда ничего не пишет.
   */
  stageTemperatures?: Partial<Record<GenerationStepId, number>>;
}

export function buildBookPipeline({
  orderedSteps,
  stageModes,
  stageChats,
  customStages,
  adaptedPrompts = {},
  stageModels = {},
  stageTemperatures = {},
}: BuildBookPipelineArgs): Pipeline {
  const builtIn: PipelineStage[] = orderedSteps.map(step => {
    const agentId = STEP_TO_DEFAULT_AGENT[step];
    const mode = stageModes[step] ?? 'api';
    // Внешний чат задаём только для не-API режимов; для API поле не нужно.
    const externalChatId =
      mode !== 'api' ? stageChats[step] ?? DEFAULT_EXTERNAL_CHAT_ID : undefined;
    const route = stageModels[step];
    const temperature = stageTemperatures[step];
    return {
      id: step,
      agentId,
      kind: STEP_TO_KIND[step],
      label: STEP_LABELS[step],
      icon: STEP_TO_ICON[step],
      enabled: true,
      mode,
      ...(externalChatId ? { externalChatId } : {}),
      systemPromptOverride: adaptedPrompts[agentId]?.systemPrompt,
      ...(route?.model ? { model: route.model } : {}),
      ...(route?.fallbackModel ? { fallbackModel: route.fallbackModel } : {}),
      ...(temperature !== undefined ? { temperature } : {}),
    };
  });

  const stages = customStages.reduce<PipelineStage[]>((acc, stage) => {
    const mode = stage.mode ?? 'api';
    return insertBeforeWorld(acc, {
      ...stage,
      mode,
      ...(mode !== 'api'
        ? { externalChatId: stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID }
        : {}),
    });
  }, builtIn);

  return { id: 'book_pipeline', name: 'Пайплайн книги', stages };
}
