import { type MutableRefObject } from 'react';
import { useAgentStore } from '../../stores/useAgentStore';
import { resolvePromptSetId } from '../../data/workTypes';
import { buildAdHocStage } from '../../utils/adHocStage';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { launchAgentChannel } from '../../utils/launchChannel';
import { Book } from '../../types/book';
import { WriterChannelBridge } from './workspaceTypes';

/**
 * Канал ручного запуска агента: `external` — диалог этапа в чате, `api` —
 * вызов раннера.
 *
 * Живёт отдельно от `useAgentRuns` не ради красоты: файл обработчиков уже
 * перешагнул тогдашний порог размера (500 строк — сейчас порог 1500, см.
 * `scripts/sizeAllowlist.mjs`), а разрешение канала — чистая функция от
 * книги и моста, без единого обработчика. Сегмент `Пайплайн | API | Чат`
 * читается **в момент вызова**, а не на рендере: пункты меню, палитра и свои
 * агенты слушаются того же выбора, что и главная кнопка.
 */
export function useStageChannel(args: {
  currentBook: Book | null;
  /** Мост во внешний контур: открыть этап в чате (создаётся позже). */
  bridge: MutableRefObject<WriterChannelBridge | null>;
}) {
  const { currentBook, bridge } = args;

  /**
   * Открыть агента во внешнем чате. Этапа в пайплайне может не быть (служебный
   * или свой агент) — тогда собирается ad-hoc этап: молча проваливаться в API
   * после выбора «Внешний чат» нельзя. `false` — только пока мост в диалог ещё
   * не создан (первый рендер): открывать нечего.
   */
  const openStageInChat = (
    agentId: string,
    notice?: string,
    options?: { chapterNumber?: number; critiqueSummary?: string }
  ): boolean => {
    const channel = bridge.current;
    if (!channel) return false;
    const stages = resolveRunStages(currentBook);
    const index = stages.findIndex(stage => stage.agentId === agentId);
    if (index >= 0) {
      channel.openExternalStage(
        stages[index],
        index,
        false,
        notice,
        options?.chapterNumber,
        options?.critiqueSummary
      );
      return true;
    }
    const name =
      useAgentStore.getState().getConfig(agentId, resolvePromptSetId(currentBook))?.name ??
      agentId;
    channel.openExternalStage(
      buildAdHocStage({ agentId, label: name }),
      -1,
      false,
      notice,
      options?.chapterNumber,
      options?.critiqueSummary
    );
    return true;
  };

  /** Агент идёт во внешний чат: канал книги (или ручной запуск) говорит `external`. */
  const runsInChat = (agentId: string): boolean =>
    !!currentBook && launchAgentChannel(currentBook, agentId) === 'external';

  return { openStageInChat, runsInChat };
}
