/**
 * Шов режима отладки моделей: один вопрос — «класть результат в пробы или
 * записывать в книгу».
 *
 * Места вызова не знают про очередь: они спрашивают `isModelDebugOn(agentId)` и
 * при `true` **сами** пропускают запись, отдавая результат пробе
 * (`queueProbe`). Второго пути записи не появляется: `apply` пробы вызывает тот
 * же мутатор `useBookStore`, что и обычный код.
 *
 * Проба не «пропадает молча»: сразу после постановки в очередь автор получает
 * тост с действием «Открыть», а во время прогона — чипс «Отладка · N» в полосе.
 */
import type { DebugProbe, ProbeAgentId } from '../types/debugProbe';
import { modelDebugAgent } from '../data/modelDebugAgents';
import { useDebugProbesStore } from '../stores/useDebugProbesStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { emitAppCommand } from './commandBus';
import { describeStageRoute } from './stageModelRouting';
import { showActionToast } from './toast';

export { MODEL_DEBUG_AGENTS, MODEL_DEBUG_AGENT_IDS, modelDebugAgent } from '../data/modelDebugAgents';
export type { ModelDebugAgentMeta } from '../data/modelDebugAgents';

/** Включена ли отладка **для этого агента**: главный тумблер и чек-лист. */
export function isModelDebugOn(agentId: ProbeAgentId): boolean {
  const { modelDebug } = useSettingsStore.getState();
  return modelDebug.enabled && modelDebug.agents.includes(agentId);
}

/** Открыть очередь проб. Вход один — команда шины (палитра, тост, настройки). */
export function openDebugProbes(): void {
  emitAppCommand({ type: 'open-debug-probes' });
}

/**
 * Подпись модели вызова для пробы.
 *
 * Приоритет тот же, что у `resolveAgentModelRoute`: запомненная модель агента
 * сильнее глобальных настроек. Считается на момент вызова — проба не
 * пересчитывает модель задним числом, иначе подпись «кто отвечал» врала бы.
 */
export function probeModelLabel(agentId: string): string {
  const remembered = useSettingsStore.getState().agentModels[agentId];
  return describeStageRoute(remembered ?? null);
}

/**
 * Положить результат в очередь проб вместо записи в книгу.
 *
 * Возвращает `false`, если агент вне реестра отладки: вызывающий код в этом
 * случае пишет результат обычным путём, а не теряет его молча.
 */
export function queueProbe(probe: Omit<DebugProbe, 'id' | 'at'>): boolean {
  const agent = modelDebugAgent(probe.agentId);
  if (!agent) return false;
  useDebugProbesStore.getState().push(probe);
  showActionToast(`${agent.label}: проба ждёт решения`, {
    description: `${probe.target} · книга не изменилась`,
    actionLabel: 'Открыть',
    onAction: openDebugProbes,
  });
  return true;
}
