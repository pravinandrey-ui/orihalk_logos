import React from 'react';
import type { AgentConfig, AgentId } from '../../types/agent';
import { AgentTile } from './AgentTile';

export interface AgentTilesProps {
  ids: string[];
  configs: Record<AgentId, AgentConfig>;
  selectedAgentId: AgentId;
  onSelect: (id: AgentId) => void;
  /** Агенты, промпт которых переопределён под открытую книгу. */
  adaptedAgentIds: Set<string>;
  /** Бейдж «служебный» — только вне группы «Служебные». */
  showServiceBadge?: boolean;
}

/**
 * Сетка плиток агентов — одна колонка на телефоне, две от `sm`, три от `xl`.
 *
 * Почему не одна: в колонке 288px плитка была бы 140px, и описание в ней не
 * читалось. Почему три от `xl`: в контейнере `max-w-6xl` две колонки давали
 * плитку ~548px — вдвое шире нужного, а восемь агентов занимали четыре ряда;
 * три колонки — это плитка ~360px и три ряда. Ниже `xl` ширины на три не хватает.
 */
export const AgentTiles: React.FC<AgentTilesProps> = ({
  ids,
  configs,
  selectedAgentId,
  onSelect,
  adaptedAgentIds,
  showServiceBadge = true,
}) => (
  <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
    {ids.map(id => {
      const agent = configs[id];
      if (!agent) return null;
      return (
        <AgentTile
          key={id}
          agent={agent}
          selected={selectedAgentId === id}
          adapted={adaptedAgentIds.has(id)}
          showServiceBadge={showServiceBadge}
          onSelect={() => onSelect(id)}
        />
      );
    })}
  </div>
);
