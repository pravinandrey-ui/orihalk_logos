import React, { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { AppearanceCard } from './AppearanceCard';
import { EditorSettingsCard } from './EditorSettingsCard';
import { IssueNotifyCard } from './IssueNotifyCard';
import { VolumeCountersSettings } from '../agents-config/VolumeCountersSettings';
import { ChatOpenSettingsCard } from './ChatOpenSettingsCard';
import { ChatBrowserSettingsCard } from './ChatBrowserSettingsCard';
import { settingsAnchor } from '../../data/settingsRegistry';
import { InterfaceComplexityCard } from './InterfaceComplexityCard';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

type InterfaceTab = 'theme' | 'reading' | 'layout' | 'counters' | 'notify';

interface InterfaceSectionProps {
  highlight?: string | null;
  renderShell: (anchorId: string, children: React.ReactNode) => React.ReactNode;
  showExpertChats: boolean;
  onToggleExpert: () => void;
  sidebar?: React.ReactNode;
}

const TABS: Array<{ id: InterfaceTab; label: string; anchors: string[] }> = [
  { id: 'theme', label: 'Тема', anchors: [settingsAnchor('appearance')] },
  { id: 'reading', label: 'Чтение', anchors: [settingsAnchor('editor')] },
  { id: 'layout', label: 'Раскладка и масштаб', anchors: [settingsAnchor('appearance-layout')] },
  { id: 'counters', label: 'Счётчики', anchors: [settingsAnchor('volume')] },
  { id: 'notify', label: 'Уведомления', anchors: [settingsAnchor('notify')] },
];

/**
 * «Вид и чтение»: под-разделы с одним открытым блоком вместо длинной простыни.
 * Якоря поиска/палитры (`appearance`, `editor`, `volume`, `notify`) переключают
 * нужную вкладку и подсвечивают карточку.
 */
export const InterfaceSection: React.FC<InterfaceSectionProps> = ({
  highlight = null,
  renderShell,
  showExpertChats,
  onToggleExpert,
}) => {
  const [active, setActive] = useState<InterfaceTab>('theme');
  const { showAi, showExpert } = useInterfaceMode();

  useEffect(() => {
    const match = TABS.find(tab => highlight && tab.anchors.includes(highlight));
    if (match) setActive(match.id);
  }, [highlight]);

  const renderTab = () => {
    switch (active) {
      case 'theme':
        return renderShell('appearance', <AppearanceCard part="theme" />);
      case 'reading':
        return renderShell('editor', <EditorSettingsCard />);
      case 'layout':
        return (
          <div id={settingsAnchor('appearance-layout')} data-testid="settings-card-appearance-layout">
            <AppearanceCard part="layout" />
          </div>
        );
      case 'counters':
        return renderShell('volume', <VolumeCountersSettings />);
      case 'notify':
        return renderShell('notify', <IssueNotifyCard />);
    }
  };

  return (
    <div className="space-y-4">
      <InterfaceComplexityCard />
      <div
        role="tablist"
        aria-label="Подразделы вида и чтения"
        data-testid="settings-interface-tabs"
        className="flex flex-wrap gap-1.5 rounded-2xl border border-border bg-card p-1.5"
      >
        {TABS.map(tab => {
          const isActive = tab.id === active;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`settings-interface-tab-${tab.id}`}
              onClick={() => setActive(tab.id)}
              className={cn(
                'rounded-xl px-3 py-1.5 text-2xs font-semibold transition-colors',
                isActive
                  ? 'border border-primary/30 bg-primary/10 text-zinc-900 shadow-sm dark:text-zinc-100'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div data-testid={`settings-interface-panel-${active}`}>{renderTab()}</div>

      {showAi && showExpert && (
      <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <button
          type="button"
          onClick={onToggleExpert}
          className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-foreground"
          data-testid="settings-expert-chats-toggle"
        >
          <span>Для опытных: внешние чаты и браузер чатов</span>
          <span className="text-2xs text-muted-foreground">
            {showExpertChats ? 'Скрыть' : 'Показать'}
          </span>
        </button>
        <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
          Нужно только если вы работаете с ИИ через сторонние чаты. Обычному письму эти
          настройки не требуются.
        </p>
        {showExpertChats && (
          <div className="mt-3 space-y-4">
            {renderShell('chats', <ChatOpenSettingsCard />)}
            {renderShell('chat-browser', <ChatBrowserSettingsCard />)}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
