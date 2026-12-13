import React from 'react';
import { Search } from 'lucide-react';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandIcon,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '../ui/command';
import { cn } from '@/lib/utils';
import { BRAND } from '../../utils/brand';
import type { AppTab } from '../layout/AppHeader';
import type { ExportKind, TransferTab } from '../transfer/TransferWizard';
import { type PaletteGroupId, type PaletteItem } from './paletteActions';
import { useCommandPaletteItems } from './useCommandPaletteItems';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: AppTab;
  zenMode: boolean;
  onSelectTab: (tab: AppTab) => void;
  onOpenApiSettings: () => void;
  onOpenApiStats: () => void;
  onOpenTransfer: (tab: TransferTab, kind?: ExportKind) => void;
  onToggleZen: () => void;
}

/**
 * Группы палитры. Имена совпадают с языком остального приложения: агенты — это
 * агенты (а не «Детали»), разделы — реестр `TABS` из шапки, а «Действия» и
 * «Настройки и сервис» разведены по смыслу: первое меняет книгу, второе —
 * приложение.
 */
const GROUP_TITLES: Record<PaletteGroupId, string> = {
  chapters: 'Главы',
  sections: 'Разделы',
  agents: 'Агенты',
  actions: 'Действия',
  settings: 'Настройки и сервис',
};

const GROUP_ORDER: PaletteGroupId[] = ['chapters', 'sections', 'agents', 'actions', 'settings'];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onOpenChange,
  activeTab,
  zenMode,
  onSelectTab,
  onOpenApiSettings,
  onOpenApiStats,
  onOpenTransfer,
  onToggleZen,
}) => {
  const items = useCommandPaletteItems({
    activeTab,
    zenMode,
    onSelectTab,
    onOpenApiSettings,
    onOpenApiStats,
    onOpenTransfer,
    onToggleZen,
  });

  const handleSelect = (item: PaletteItem) => {
    if (item.disabled) return;
    onOpenChange(false);
    item.run();
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} className="pb-0">
      <Command
        // cmdk по умолчанию ищет по тексту строки; id даёт предсказуемый сброс
        // выделения при каждом открытии палитры.
        key={open ? 'open' : 'closed'}
        // Vim-клавиши cmdk (Ctrl+K/J/N/P) конфликтуют с глобальными хоткеями:
        // Ctrl+K обязан закрывать/открывать палитру, а не двигать выделение.
        vimBindings={false}
        filter={(value, search) => {
          if (!search) return 1;
          return value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
        }}
      >
        <div className="flex items-center gap-2.5 border-b border-zinc-200/80 px-4 transition-colors focus-within:bg-primary/[0.04] dark:border-zinc-800">
          <Search className="h-4 w-4 shrink-0 text-primary" />
          <CommandInput placeholder="Поиск глав, агентов, действий и настроек…" autoFocus />
          <kbd className="hidden shrink-0 rounded-lg border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground sm:block dark:border-zinc-800 dark:bg-zinc-900">
            Esc
          </kbd>
        </div>

        <CommandList>
          <CommandEmpty>Ничего не найдено</CommandEmpty>

          {GROUP_ORDER.map(group => {
            const groupItems = items.filter(item => item.group === group);
            if (groupItems.length === 0) return null;

            return (
              <CommandGroup key={group} heading={GROUP_TITLES[group]}>
                {groupItems.map(item => {
                  const Icon = item.icon;
                  return (
                    <CommandItem
                      key={item.id}
                      value={`${item.label} ${item.keywords ?? ''} ${item.detail ?? ''}`}
                      disabled={item.disabled}
                      onSelect={() => handleSelect(item)}
                    >
                      <CommandIcon className={item.iconClassName}>
                        <Icon className="h-3.5 w-3.5" />
                      </CommandIcon>

                      <span className="flex min-w-0 flex-col">
                        <span
                          className={cn(
                            'truncate font-medium',
                            item.disabled
                              ? 'text-muted-foreground dark:text-muted-foreground'
                              : 'text-zinc-700 dark:text-zinc-200'
                          )}
                        >
                          {item.label}
                        </span>
                        {item.detail && (
                          <span className="truncate text-2xs leading-snug text-muted-foreground">
                            {item.detail}
                          </span>
                        )}
                      </span>

                      {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            );
          })}
        </CommandList>

        <div className="flex items-center justify-between gap-2 border-t border-zinc-200/80 px-4 py-2.5 text-2xs text-muted-foreground dark:border-zinc-800">
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <CommandShortcut>↑↓</CommandShortcut> выбрать
            </span>
            <span className="flex items-center gap-1">
              <CommandShortcut>↵</CommandShortcut> открыть
            </span>
            <span className="flex items-center gap-1">
              <CommandShortcut>Esc</CommandShortcut> закрыть
            </span>
          </span>
          <span className="hidden font-medium uppercase tracking-wider text-zinc-300 sm:block dark:text-zinc-600">
            {BRAND.name}
          </span>
        </div>
      </Command>
    </CommandDialog>
  );
};
