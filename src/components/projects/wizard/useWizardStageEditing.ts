/**
 * Правка контура этапов в мастере: пресет режимов, режим и чат одного этапа,
 * свои агенты и подсказка жанрового набора.
 *
 * Почему отдельный модуль: это не состояние мастера, а правило «режим этапа →
 * чат по умолчанию → пресет режимов = „Свой“». Каждая ручная правка идёт одним
 * путём, и здесь оно записано один раз; `SetupWizard.tsx` только подключает его к
 * своим сеттерам (файл мастера держит бюджет строк).
 */
import type { GenerationStepId } from '../../../types/book';
import type { PipelineStage, StageMode } from '../../../types/pipeline';
import type { PromptSetId } from '../../../agents/prompts/sets/types';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../../../data/externalChats';
import { contourForPromptSet } from '../../../data/genreSets';
import { useAgentStore } from '../../../stores/useAgentStore';
import { showSuccess } from '../../../utils/toast';
import {
  applyStageModePreset,
  mergeGenreStageHint,
  type StageModePresetId,
} from '../setupWizardConfig';
import { STEP_LABELS } from '../../../data/generationSteps';

interface WizardStageEditing {
  orderedSteps: GenerationStepId[];
  /** Набор промптов книги: его контур и его тексты — правда мастера. */
  promptSetId: PromptSetId;
  setSteps: React.Dispatch<React.SetStateAction<GenerationStepId[]>>;
  setStageModes: React.Dispatch<React.SetStateAction<Record<GenerationStepId, StageMode>>>;
  setStageChats: React.Dispatch<React.SetStateAction<Partial<Record<GenerationStepId, string>>>>;
  setStageModePreset: React.Dispatch<React.SetStateAction<StageModePresetId>>;
  setCustomStages: React.Dispatch<React.SetStateAction<PipelineStage[]>>;
}

export function useWizardStageEditing({
  orderedSteps,
  promptSetId,
  setSteps,
  setStageModes,
  setStageChats,
  setStageModePreset,
  setCustomStages,
}: WizardStageEditing) {
  /**
   * Готовый пресет режимов: каждому этапу — свой канал, внешним сразу чат по
   * умолчанию (иначе этап «внешний» без чата некуда отправить).
   */
  const applyPreset = (preset: StageModePresetId) => {
    if (preset === 'custom') {
      setStageModePreset('custom');
      return;
    }
    const modes = applyStageModePreset(preset, orderedSteps);
    setStageModes(prev => ({ ...prev, ...modes }));
    setStageChats(prev => {
      const next = { ...prev };
      for (const step of orderedSteps) {
        if (modes[step] !== 'api' && !next[step]) next[step] = DEFAULT_EXTERNAL_CHAT_ID;
      }
      return next;
    });
    setStageModePreset(preset);
  };

  /** Ручная правка режима этапа переключает пресет на «Свой» и подставляет чат. */
  const updateStageMode = (step: GenerationStepId, mode: StageMode) => {
    setStageModes(prev => ({ ...prev, [step]: mode }));
    setStageChats(prev =>
      mode !== 'api' && !prev[step] ? { ...prev, [step]: DEFAULT_EXTERNAL_CHAT_ID } : prev
    );
    setStageModePreset('custom');
  };

  /** Выбор внешнего чата для конкретного этапа. */
  const updateStageChat = (step: GenerationStepId, chatId: string) =>
    setStageChats(prev => ({ ...prev, [step]: chatId }));

  /**
   * «Добавить этапы жанра»: контур **набора книги** дополняет состав, а не
   * перезаписывает его. Тост называет только фактически добавленное — иначе
   * кнопка выглядела бы сработавшей при пустой правке.
   */
  const applyStageHint = () => {
    const { steps, added } = mergeGenreStageHint(orderedSteps, contourForPromptSet(promptSetId));
    setSteps(steps);
    // Состав изменился вручную — пресет канала больше не описывает его целиком.
    if (added.length > 0) setStageModePreset('custom');
    showSuccess(
      added.length > 0
        ? `Добавлены этапы: ${added.map(step => STEP_LABELS[step]).join(', ')}`
        : 'Все этапы рекомендованного контура уже включены'
    );
  };

  /** Свой агент встаёт перед «Миром»: мир видит итог всех правок. */
  const addCustomStage = (agentId: string) => {
    const agent = useAgentStore.getState().getConfig(agentId, promptSetId);
    if (!agent) return;
    setCustomStages(prev => {
      if (prev.some(stage => stage.agentId === agentId)) return prev;
      return [
        ...prev,
        {
          id: `custom:${agentId}`,
          agentId,
          kind: 'analysis',
          label: agent.name,
          icon: 'message',
          enabled: true,
          mode: 'api',
        },
      ];
    });
  };

  const removeCustomStage = (id: string) => setCustomStages(prev => prev.filter(stage => stage.id !== id));

  const updateCustomStage = (id: string, partial: Partial<PipelineStage>) =>
    setCustomStages(prev => prev.map(stage => (stage.id === id ? { ...stage, ...partial } : stage)));

  return {
    applyPreset,
    applyStageHint,
    updateStageMode,
    updateStageChat,
    addCustomStage,
    removeCustomStage,
    updateCustomStage,
  };
}
