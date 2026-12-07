import React, { useMemo } from 'react';
import { Bot } from 'lucide-react';
import { useRunStore } from '../../stores/useRunStore';
import {
  RUN_SERVICE_AGENT_IDS,
  SERVICE_AGENT_BY_ID,
  serviceAgentInfo,
} from '../../data/serviceAgents';
import type { MetaAgentId } from '../../types/agent';

/**
 * «Служебные в этом прогоне»: кто сработал и сколько раз.
 *
 * Автор выбрал этапы, но в главе работают ещё паспорт, компактор и финализатор.
 * Чипсы считаются группировкой журнала по `agentId` — второго учёта нет, а
 * пауза «ждёт паспорт» помечает агента как ожидающего прямо здесь.
 */
export const RunServiceChips: React.FC<{
  /** Какая пауза висит сейчас: `chapterMeta` — ждёт паспорт главы. */
  waitingAgentId?: MetaAgentId | null;
}> = ({ waitingAgentId = null }) => {
  const events = useRunStore(state => state.events);

  const counted = useMemo(() => {
    const counts = new Map<string, number>();
    for (const event of events) {
      if (!event.agentId || !RUN_SERVICE_AGENT_IDS.includes(event.agentId)) continue;
      counts.set(event.agentId, (counts.get(event.agentId) ?? 0) + 1);
    }
    return counts;
  }, [events]);

  const visible = useMemo(() => {
    const ids = new Set([...counted.keys(), ...(waitingAgentId ? [waitingAgentId] : [])]);
    return [...ids];
  }, [counted, waitingAgentId]);

  if (visible.length === 0) return null;

  return (
    <div
      data-testid="run-service-chips"
      className="flex flex-wrap items-center gap-1.5 text-2xs"
    >
      <span className="flex items-center gap-1 font-semibold text-muted-foreground">
        <Bot className="h-3 w-3 shrink-0" aria-hidden />
        Служебные в этом прогоне
      </span>
      {visible.map(id => {
        const entry = SERVICE_AGENT_BY_ID[id];
        const { name } = serviceAgentInfo(id as MetaAgentId);
        const count = counted.get(id) ?? 0;
        const waiting = waitingAgentId === id;
        return (
          <span
            key={id}
            data-testid={`run-service-chip-${id}`}
            title={entry?.when}
            className={
              waiting
                ? 'flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 font-semibold text-warning dark:bg-warning/15'
                : 'flex items-center gap-1 rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300'
            }
          >
            {name}
            <span className="tabular-nums text-muted-foreground">
              {waiting ? '· ждёт' : `· ${count}`}
            </span>
          </span>
        );
      })}
    </div>
  );
};
