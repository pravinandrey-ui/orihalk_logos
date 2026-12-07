import React, { useEffect, useState } from 'react';
import { useAgentStore } from '../../stores/useAgentStore';
import { useBookStore } from '../../stores/useBookStore';
import { AgentId } from '../../types/agent';
import { Button } from '../ui/button';
import { SegmentedControl } from '../ui/segmented-control';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { PromptWorkshopRequest } from '../../types/promptWorkshop';
import { PipelinesPanel } from './PipelinesPanel';
import { AgentsTab } from './AgentsTab';
import type { PromptSetId } from '../../agents/prompts/sets';
import { resolvePromptSetId } from '../../data/workTypes';
import { DETAILS_TAB_LABELS } from '../../data/detailsTabs';
import { ExternalPromptsPanel } from './ExternalPromptsPanel';
import { LibraryPanel } from './LibraryPanel';
import { subscribeAppCommands } from '../../utils/commandBus';
import { askConfirm } from '../../utils/confirmAction';
import { cn } from '@/lib/utils';
import { SectionHeader } from '../layout/SectionHeader';
import { SECTION_CONTAINER, SECTION_STACK } from '../layout/sectionChrome';
import { Bot, Library, Layers, RotateCcw, GitBranch, MessageSquare, MoreHorizontal } from 'lucide-react';

type ManagerTab = 'agents' | 'pipelines' | 'external' | 'library';

/**
 * Четыре вкладки раздела: полоса прокручивается по горизонтали, подписи не
 * переносятся — на узких экранах «Промпт-мастерская» больше не сжимается в
 * нечитаемую строку. Настройки интерфейса (счётчики объёма, режим редактора)
 * переехали в отдельный раздел «Настройки».
 */
const MANAGER_TABS: Array<{
  id: ManagerTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'agents', label: DETAILS_TAB_LABELS.agents, icon: Bot },
  { id: 'pipelines', label: DETAILS_TAB_LABELS.pipelines, icon: GitBranch },
  { id: 'external', label: DETAILS_TAB_LABELS.external, icon: MessageSquare },
  { id: 'library', label: DETAILS_TAB_LABELS.library, icon: Library },
];

export interface AgentManagerProps {
  /** Вкладка, открываемая при монтировании (deep-link через шину команд). */
  initialTab?: ManagerTab;
  /** Deep-link внутрь «Промпт-мастерской»: под-вкладка и цель шаблона обёртки. */
  workshopRequest?: PromptWorkshopRequest | null;
  /** Запрос мастерской применён — его нужно сбросить, чтобы он не «залипал». */
  onWorkshopRequestHandled?: () => void;
}

/**
 * Хост раздела «Детали»: шапка, четыре под-вкладки и общее состояние выбора.
 *
 * Сами вкладки живут отдельными файлами: «Агенты» — `AgentsTab` (плитки и
 * редактор), остальные и так были самостоятельными панелями. Здесь остаётся
 * только то, что общее для вкладок: набор промптов, выбранный агент и deep-link.
 */
export const AgentManager: React.FC<AgentManagerProps> = ({
  initialTab,
  workshopRequest,
  onWorkshopRequestHandled,
}) => {
  // Набор промптов: правка, сброс и баннер обновлений считаются по выбранному
  // набору, поэтому «Книга и рассказ» и «Сборник» живут раздельно.
  const [promptSet, setPromptSet] = useState<PromptSetId>('base');
  // Выбранный агент хранится по id: в другом наборе его может не быть (свой агент
  // живёт только в своём наборе) — эффект ниже вернёт выбор к «Архитектору сюжета».
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId>('outliner');
  const [tab, setTab] = useState<ManagerTab>(initialTab ?? 'agents');

  const configs = useAgentStore(state => state.configsBySet[promptSet]);
  const resetAllAgents = useAgentStore(state => state.resetAllAgents);
  const currentBookId = useBookStore(state => state.currentBook?.id);

  // Открытая книга задаёт набор по умолчанию: править промпты сборника логично
  // сразу в наборе сборника, не переключаясь вручную. Книгу читаем свежей из
  // стора (`getState`), а в зависимостях стоит только её `id` — иначе чужая
  // правка главы перезаписывала бы выбранный набор на каждом рендере.
  useEffect(() => {
    const book = useBookStore.getState().currentBook;
    if (book) setPromptSet(resolvePromptSetId(book));
  }, [currentBookId]);

  // В другом наборе выбранного агента может не быть (свой агент живёт в своём
  // наборе) — возвращаемся к первому встроенному.
  useEffect(() => {
    if (!configs[selectedAgentId]) setSelectedAgentId('outliner');
  }, [configs, selectedAgentId]);

  // Deep-link: компонент уже смонтирован — переключаем вкладку по команде.
  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(
    () =>
      subscribeAppCommands(command => {
        if (command.type !== 'open-agent-tab') return;
        setTab(command.tab);
        // Deep-link внутри вкладки: «Показать у агента» из чек-листа качества.
        if (command.agentId) setSelectedAgentId(command.agentId as AgentId);
      }),
    []
  );

  /** Сброс всех встроенных промптов: разрушающее действие, спрашиваем явно. */
  const resetAllPrompts = async () => {
    const confirmed = await askConfirm({
      title: 'Сбросить все промпты?',
      description:
        'Встроенные агенты вернутся к стандартным настройкам. Ваши правки промптов будут потеряны.',
      confirmLabel: 'Сбросить все',
      danger: true,
    });
    if (confirmed) resetAllAgents(promptSet);
  };

  return (
    <div className={cn(SECTION_CONTAINER, SECTION_STACK)}>
      {/* Шапка раздела + под-вкладки. Пиктограмма шапки — **одна** и стабильная
          (раздел «Детали»); какую под-вкладку видно, показывает
          `SegmentedControl` ниже. Раньше квадрат перекрашивался по вкладкам, а
          рядом в `h1` стоял второй глиф `Layers` — два знака об одном. */}
      <SectionHeader
        icon={Layers}
        title="Детали"
        hint="Агенты, пайплайны, промпт-мастерская и библиотека"
        actions={
          tab === 'agents' ? (
            <div className="flex flex-wrap items-center gap-2">
              {/* Разрушающий сброс — в ⋯: случайно нажать его в шапке слишком легко. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    aria-label="Ещё действия с агентами"
                    data-testid="agents-overflow"
                    className="h-9 w-9 rounded-xl p-0"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 rounded-xl">
                  <DropdownMenuItem
                    onSelect={() => {
                      void resetAllPrompts();
                    }}
                    data-testid="agents-reset-all"
                    className="cursor-pointer items-start gap-2 rounded-lg text-xs text-danger focus:text-danger"
                  >
                    <RotateCcw className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="flex flex-col gap-0.5">
                      <span className="font-semibold">Сбросить все промпты</span>
                      <span className="text-2xs leading-snug text-muted-foreground">
                        Встроенные агенты вернутся к стандартным настройкам
                      </span>
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : undefined
        }
      />

      {/* Вкладки: их четыре — полоса прокручивается, подписи не переносятся */}
      <SegmentedControl
        value={tab}
        onChange={setTab}
        options={MANAGER_TABS.map(item => {
          const Icon = item.icon;
          return {
            id: item.id,
            label: item.label,
            icon: <Icon className="h-3.5 w-3.5" />,
          };
        })}
        ariaLabel="Вкладки раздела «Детали»"
        semantics="tabs"
        fill
        scroll
      />

      {tab === 'pipelines' ? (
        <PipelinesPanel />
      ) : tab === 'external' ? (
        <ExternalPromptsPanel
          request={workshopRequest}
          onRequestApplied={onWorkshopRequestHandled}
        />
      ) : tab === 'library' ? (
        <LibraryPanel />
      ) : (
        <AgentsTab
          promptSet={promptSet}
          onPromptSetChange={setPromptSet}
          selectedAgentId={selectedAgentId}
          onSelectAgent={setSelectedAgentId}
          onOpenPipelines={() => setTab('pipelines')}
        />
      )}
    </div>
  );
};
