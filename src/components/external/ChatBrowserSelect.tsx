import React from 'react';
import { COLLAPSE, EXTERNAL_CHAT } from '../icons/semantics';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Button } from '../ui/button';
import {
  EXTERNAL_CHATS,
  compareExternalChats,
  type ExternalChat,
} from '../../data/externalChats';

/** Группы доступности — тот же язык, что у карточек чатов. */
const GROUPS = [
  { availability: 'ru' as const, label: 'Доступно' },
  { availability: 'restricted' as const, label: 'Требует прокси' },
];

export interface ChatBrowserSelectProps {
  /** Текущий сервис; для своего адреса это псевдо-id `custom`. */
  currentId: string;
  /** Открыт свой адрес, а не чат из реестра. */
  isCustom: boolean;
  /** Подпись текущего профиля: имя чата или host своего адреса. */
  currentLabel: string;
  onSelect: (chatId: string) => void;
  /** Свой адрес: включить черновик адресной строки и перевести в неё фокус. */
  onCustom: () => void;
}

/**
 * Выпадающий список чатов в шапке встроенного браузера.
 *
 * Не модалка: список живёт рядом с адресной строкой, сортируется по
 * применимости к прозе и не уводит из браузера. «Свой адрес» — последний пункт:
 * он открывает редактируемый черновик в адресной строке.
 */
export const ChatBrowserSelect: React.FC<ChatBrowserSelectProps> = ({
  currentId,
  isCustom,
  currentLabel,
  onSelect,
  onCustom,
}) => {
  const groups = GROUPS.map(group => ({
    ...group,
    chats: EXTERNAL_CHATS.filter(chat => chat.availability === group.availability)
      .slice()
      .sort(compareExternalChats),
  }));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="chat-browser-select"
          className="h-8 min-w-0 max-w-[190px] justify-between gap-2 rounded-lg px-2.5 text-xs font-normal"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <EXTERNAL_CHAT className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{currentLabel || (isCustom ? 'Свой адрес' : 'Чат')}</span>
          </span>
          <COLLAPSE className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[60vh] w-72 overflow-y-auto">
        {groups.map((group, index) => {
          if (group.chats.length === 0) return null;
          return (
            <React.Fragment key={group.availability}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel className="px-2 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </DropdownMenuLabel>
              {group.chats.map((chat: ExternalChat) => (
                <DropdownMenuItem
                  key={chat.id}
                  data-testid={`chat-browser-option-${chat.id}`}
                  onSelect={() => onSelect(chat.id)}
                  className="gap-2 rounded-lg"
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      chat.availability === 'ru' ? 'bg-success' : 'bg-zinc-400'
                    )}
                  />
                  <span className="min-w-0 flex-1 truncate">{chat.name}</span>
                  {chat.id === currentId && (
                    <span className="shrink-0 text-2xs text-primary">сейчас</span>
                  )}
                </DropdownMenuItem>
              ))}
            </React.Fragment>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          data-testid="chat-browser-custom"
          onSelect={onCustom}
          className="gap-2 rounded-lg"
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
          <span className="min-w-0 flex-1">Свой адрес…</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
