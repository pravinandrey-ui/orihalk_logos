import React from 'react';
import { SERVICE_AGENT } from '../icons/semantics';
import { resolveMetaChannel } from '../../utils/metaChannel';
import { SERVICE_AGENTS, SERVICE_AGENT_GROUPS, serviceAgentInfo } from '../../data/serviceAgents';
import { SERVICE_AGENT_ICONS } from '../workspace/serviceAgentIcons';
import type { Book } from '../../types/book';

/**
 * Список служебных агентов по группам — один вид на «Пайплайны» и мастер книги.
 *
 * Канал показывается только там, где за него отвечает книга (`showChannel`).
 * В мастере книги канал ещё не выбран, поэтому чипс был бы выдумкой: там остаются
 * имя и момент запуска.
 */
export const ServiceAgentList: React.FC<{
  book?: Book | null;
  /** Показать чипс канала (только для существующей книги). */
  showChannel?: boolean;
  testIdPrefix?: string;
}> = ({ book = null, showChannel = false, testIdPrefix = 'service-agent' }) => (
  <>
    {SERVICE_AGENT_GROUPS.map(group => (
      <div key={group.id} className="space-y-1">
        <span className="block text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          {group.label}
        </span>
        <ul className="space-y-1">
          {SERVICE_AGENTS.filter(entry => entry.group === group.id).map(entry => {
            const Icon = SERVICE_AGENT_ICONS[entry.id] ?? SERVICE_AGENT;
            const { name } = serviceAgentInfo(entry.id);
            const channel = showChannel ? resolveMetaChannel(book, entry.id) : null;
            return (
              <li
                key={entry.id}
                data-testid={`${testIdPrefix}-${entry.id}`}
                className="flex min-w-0 items-start gap-2 rounded-lg px-1.5 py-1 text-2xs leading-snug hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
              >
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-zinc-800 dark:text-zinc-100">
                    {name}
                  </span>
                  <span className="block text-muted-foreground">{entry.when}</span>
                </span>
                {channel && (
                  <span
                    className={
                      channel === 'api'
                        ? 'shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 font-semibold text-primary dark:bg-primary/15'
                        : 'shrink-0 rounded-full bg-zinc-100 px-1.5 py-0.5 font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                    }
                  >
                    {channel === 'api' ? 'API' : 'Внешний чат'}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    ))}
  </>
);
