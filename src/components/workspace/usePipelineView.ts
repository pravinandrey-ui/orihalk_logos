import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { useManualChannelStore } from '../../stores/useManualChannelStore';
import { Book, Chapter, GenerationChannel } from '../../types/book';
import { PipelineStage } from '../../types/pipeline';
import {
  resolveCurrentStageIndex,
  resolveManualStageChannel,
  stageChannelForRun,
  stageMode,
} from '../../utils/pipelineResolve';
import { iconForStage } from './stageIcons';
import { SERVICE_AGENT_ICONS } from './serviceAgentIcons';
import { isStageDone } from './workspaceTypes';
import { serviceStagesForView } from '../../utils/serviceStageStatus';
import type { MetaAgentId } from '../../types/agent';
import type { PipelineStepDefinition, PipelineStepMode } from './PipelineStepper';
import type { PipelineCurrentStage, PipelineView, ServiceStageRow } from './workspaceTypes';

/**
 * Один источник правды для «текущего этапа» рабочей зоны.
 *
 * Раньше состояние выбора жило в `WorkspaceBody`, а кнопка «Промпт этапа…»
 * считала своё «текущее» отдельно — и открывала не тот этап, который выбран в
 * степпере. Теперь выбор, статусы, режимы, канал и сам текущий этап считаются
 * здесь, а чипсы, переключатель канала и главная кнопка читают один и тот же
 * `currentStage`.
 *
 * Провенанс шага остаётся единственным источником статуса (`isStageDone`).
 *
 * **Канал.** `modes` — провенанс режимов (его показывают бейджи в списке
 * этапов). Сегмент `Пайплайн | API | Чат` — **одно значение на сессию**
 * (`useManualChannelStore`): `pipeline` означает «как настроено у книги», а
 * `api`/`external` принудительны и не зависят от выбранного этапа. Раньше
 * переопределение было поэтапным и слетало при переходе на другой чипс — отсюда
 * был и баг «выбрал Чат, кликнул другой этап — ушло в API». В книгу канал не
 * пишется (ARCHITECTURE §6 — иначе он молча перекрыл бы режимы этапов).
 */
export function usePipelineView(args: {
  /** Этапы книги (уже отфильтрованные по `enabled` и legacy-списку шагов). */
  runStages: PipelineStage[];
  book: Book | null;
  activeChapter: Chapter | undefined;
  /** Фактический канал прогона: во время прогона он важнее настройки книги. */
  runChannel: GenerationChannel | undefined;
  /** Служебный этап, на котором встал прогон (пауза паспорта главы). */
  pendingAgentId?: MetaAgentId | null;
}): PipelineView {
  const { runStages, book, activeChapter, runChannel, pendingAgentId = null } = args;
  const agentConfigs = useAgentConfigs(book);

  const sessionChannel = useManualChannelStore(state => state.channel);
  const setSessionChannel = useManualChannelStore(state => state.setChannel);
  const resetSessionChannel = useManualChannelStore(state => state.reset);

  // Выбор этапа в чипсах (null ⇒ первый невыполненный) сбрасываем при смене
  // главы/книги, чтобы чипсы шли по пайплайну, а не торчали на прошлом выборе.
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null);
  useEffect(() => {
    setSelectedStageId(null);
  }, [activeChapter?.id, book?.id]);

  // Сегмент канала сбрасывается только при смене книги: привычка «работаю через
  // чат» не должна гаснуть при листании глав.
  useEffect(() => {
    resetSessionChannel();
  }, [book?.id, resetSessionChannel]);

  const status: Record<string, boolean> = useMemo(
    () =>
      Object.fromEntries(
        runStages.map(stage => [stage.id, isStageDone(stage, book, activeChapter)])
      ),
    [runStages, book, activeChapter]
  );

  const steps: PipelineStepDefinition[] = useMemo(
    () =>
      runStages.map(stage => ({
        id: stage.id,
        label: stage.label,
        icon: iconForStage(stage.icon),
        hint: agentConfigs[stage.agentId]?.name || stage.agentId,
        agentId: stage.agentId,
      })),
    [runStages, agentConfigs]
  );

  // Режим каждого этапа: бейдж в списке «▼». Показываем **фактический** канал:
  // сегмент сессии → канал идущего прогона → режим пресета. Раньше при выбранном
  // сегменте бейджи врали, показывая режим пресета, — а сводка «Порядок: …»
  // показывала то же самое.
  const modes: Record<string, PipelineStepMode> = useMemo(
    () =>
      Object.fromEntries(
        runStages.map(stage => [
          stage.id,
          sessionChannel !== 'pipeline'
            ? sessionChannel
            : runChannel
              ? stageChannelForRun(stage, runChannel)
              : stageMode(stage),
        ])
      ),
    [runStages, runChannel, sessionChannel]
  );

  // Служебные этапы: статус — чистый предикат, иконка — карта смыслов. В строку
  // 48px они не попадают: там чипс либо навигация, либо главное действие.
  const serviceStages: ServiceStageRow[] = useMemo(
    () =>
      serviceStagesForView({ book, chapter: activeChapter, pendingAgentId }).map(row => ({
        ...row,
        icon: SERVICE_AGENT_ICONS[row.id],
      })),
    [book, activeChapter, pendingAgentId]
  );

  const currentIndex = resolveCurrentStageIndex(runStages, status, selectedStageId);
  const stage = currentIndex >= 0 ? runStages[currentIndex] : undefined;
  // «Глава завершена» — производная от того же `status`, без второго предиката:
  // два правила «что считается выполненным» разошлись бы на первой правке.
  const totalCount = runStages.length;
  const doneCount = runStages.filter(entry => status[entry.id]).length;
  const allDone = totalCount > 0 && doneCount === totalCount;

  /**
   * Канал текущего этапа: сегмент сессии → канал идущего прогона → провенанс
   * книги. Та же функция решает запуск в `handleRunStage`, поэтому кнопка и
   * переключатель не могут разойтись.
   */
  const channelFor = useCallback(
    (target: PipelineStage): 'api' | 'external' =>
      resolveManualStageChannel(
        target,
        book,
        sessionChannel !== 'pipeline'
          ? sessionChannel
          : runChannel
            ? stageChannelForRun(target, runChannel)
            : null
      ),
    [book, sessionChannel, runChannel]
  );

  const setChannel = useCallback(
    (next: GenerationChannel) => setSessionChannel(next),
    [setSessionChannel]
  );

  const currentStage: PipelineCurrentStage | null = stage
    ? {
        id: stage.id,
        label: stage.label,
        icon: iconForStage(stage.icon),
        kind: stage.kind,
        channel: channelFor(stage),
        done: !!status[stage.id],
        agentName: agentConfigs[stage.agentId]?.name || stage.agentId,
      }
    : null;

  return {
    status,
    steps,
    modes,
    serviceStages,
    currentStage,
    currentIndex,
    doneCount,
    totalCount,
    allDone,
    selectedStageId,
    selectStage: setSelectedStageId,
    sessionChannel,
    channel: stage ? channelFor(stage) : null,
    /**
     * Канал для диалога прогона: «Пайплайн» не навязывает выбор, явный сегмент —
     * предвыбирается. Сам диалог книгу не переписывает.
     */
    genSettingsChannel: sessionChannel === 'pipeline' ? undefined : sessionChannel,
    setChannel,
  };
}
