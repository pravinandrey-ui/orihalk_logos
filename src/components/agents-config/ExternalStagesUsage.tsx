import React, { useMemo } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { resolveExternalStages, stageMode } from '../../utils/pipelineResolve';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat } from '../../data/externalChats';
import { emitAppCommand } from '../../utils/commandBus';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { ArrowUpRight, GitBranch, Route } from 'lucide-react';

/** Подписи режимов, при которых этап реально уходит во внешний чат. */
const MODE_LABELS: Record<string, string> = {
  external: 'внешний',
  auto: 'авто',
};

/**
 * Секция «Где используется»: список внешних этапов активного пайплайна книги
 * (подпись, агент, чат, режим) и переход в конструктор пайплайнов. Помогает
 * связать редактируемую обёртку с местом её применения.
 */
export const ExternalStagesUsage: React.FC = () => {
  const currentBook = useBookStore(state => state.currentBook);
  const configs = useAgentConfigs();

  const stages = useMemo(() => resolveExternalStages(currentBook), [currentBook]);

  const openPipelines = () => emitAppCommand({ type: 'open-agent-tab', tab: 'pipelines' });

  return (
    <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Route className="h-4 w-4 text-primary" />
          <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
            Где используется
          </span>
          <span className="font-mono text-2xs text-muted-foreground">{stages.length}</span>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={openPipelines}
          className="h-7 gap-1.5 rounded-lg text-2xs"
        >
          <GitBranch className="h-3.5 w-3.5" /> Открыть в пайплайнах
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Button>
      </div>

      <p className="text-2xs leading-snug text-muted-foreground">
        {currentBook
          ? `Внешние этапы пайплайна книги «${currentBook.title}» — именно к ним применяется обёртка.`
          : 'Откройте книгу, чтобы увидеть её пайплайн и внешние этапы.'}
      </p>

      {stages.length === 0 ? (
        <p
          data-testid="external-stages-empty"
          className="rounded-2xl bg-zinc-50 px-3 py-4 text-center text-2xs text-muted-foreground dark:bg-zinc-800/40"
        >
          {currentBook
            ? 'В активном пайплайне нет этапов во внешнем чате.'
            : 'Книга не открыта.'}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {stages.map(stage => {
            const agentName = configs[stage.agentId]?.name || stage.agentId;
            const chat = getExternalChat(stage.externalChatId || DEFAULT_EXTERNAL_CHAT_ID);
            const mode = stageMode(stage);
            return (
              <li
                key={stage.id}
                data-testid="external-stage-usage"
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40"
              >
                <span className="text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
                  {stage.label}
                </span>
                <span className="text-2xs text-muted-foreground">{agentName}</span>
                <span className="ml-auto flex items-center gap-1.5">
                  <Badge variant="secondary" className="rounded-lg text-2xs">
                    {chat.name}
                  </Badge>
                  <Badge className="rounded-lg bg-success/10 text-2xs text-success dark:bg-success/15 dark:text-success">
                    {MODE_LABELS[mode] ?? mode}
                  </Badge>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
