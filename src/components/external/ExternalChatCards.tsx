import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, AppWindow, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '../ui/input';
import {
  ExternalChat,
  RECOMMENDED_CHATS_COLLAPSED_COUNT,
  getCollapsedChats,
  isChatLink,
} from '../../data/externalChats';
import { getExternalChatLinks, splitChatsByAvailability } from '../../utils/externalPrompt';
import { getDesktopChatBridge } from '../../utils/desktopChat';

/**
 * Группы рекомендаций в развёрнутом виде: подписи рядом с бейджами доступности.
 * Один реестр на все списки чатов — карточки в диалоге, мастерах и журнале.
 */
const CHAT_GROUPS = [
  { availability: 'ru', label: 'Доступно' },
  { availability: 'restricted', label: 'Требует прокси или недоступно в регионе' },
] as const;

interface ChatCardProps {
  chat: ExternalChat;
  isActive: boolean;
  onSelect: (chatId: string) => void;
}

/**
 * Одна карточка чата: клик по карточке выбирает чат, ссылка в названии открывает
 * сам сервис (клик по ней выбор не меняет).
 */
const ChatCard: React.FC<ChatCardProps> = ({ chat, isActive, onSelect }) => {
  const desktopChat = getDesktopChatBridge();
  return (
  <div
    data-chat-id={chat.id}
    data-testid="external-chat-card"
    role="button"
    tabIndex={0}
    aria-pressed={isActive}
    onClick={() => onSelect(chat.id)}
    onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(chat.id);
      }
    }}
    className={cn(
      'w-[calc(50%-0.25rem)] min-w-[150px] cursor-pointer rounded-xl border bg-white p-2 text-left transition-colors dark:bg-zinc-950/40',
      isActive
        ? 'border-primary/40 ring-1 ring-primary/70 dark:border-primary/30 dark:ring-primary/60'
        : 'border-zinc-200 hover:border-primary/25 dark:border-zinc-800'
    )}
  >
    <div className="flex items-start justify-between gap-1">
      {isChatLink(chat) ? (
        <a
          href={chat.url}
          target="_blank"
          rel="noreferrer"
          title={desktopChat ? 'Откроется в отдельном окне приложения' : undefined}
          onClick={event => {
            event.stopPropagation();
          }}
          className={cn(
            'inline-flex items-center gap-1 text-2xs font-medium hover:underline',
            isActive ? 'text-primary dark:text-primary' : 'text-zinc-700 dark:text-zinc-200'
          )}
        >
          {chat.availability === 'restricted' && (
            <span
              className="h-1.5 w-1.5 rounded-full bg-zinc-400"
              title="Откройте через корпоративный прокси или смените регион"
            />
          )}
          {chat.name}
          {desktopChat ? (
            <AppWindow className="w-3.5 h-3.5 opacity-60" />
          ) : (
            <ExternalLink className="w-3.5 h-3.5 opacity-60" />
          )}
        </a>
      ) : (
        <span className="text-2xs font-medium text-muted-foreground dark:text-muted-foreground">
          {chat.name} · {chat.url}
        </span>
      )}
      {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-primary dark:text-primary" />}
    </div>

    <div className="mt-1 flex flex-wrap items-center gap-1">
      {chat.russianInterface && (
        <span
          title="Русский интерфейс"
          className="rounded-lg bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground dark:bg-zinc-800 dark:text-muted-foreground"
        >
          RU
        </span>
      )}
      {chat.freeTier && (
        <span
          title="Есть бесплатный тариф"
          className="rounded-lg bg-success/10 px-1.5 py-0.5 text-2xs font-semibold text-success dark:bg-success/15 dark:text-success"
        >
          Free
        </span>
      )}
    </div>

    <p className="mt-0.5 line-clamp-2 text-2xs leading-snug text-muted-foreground dark:text-muted-foreground">
      {chat.note}
    </p>
  </div>
  );
};

export interface ExternalChatCardsProps {
  agentId?: string;
  selectedChatId: string;
  onSelect: (chatId: string) => void;
  /** Заголовок блока; по умолчанию — «Рекомендованные чаты». */
  title?: string;
  /** Начинать сразу с полного списка (модалки-пикеры). */
  defaultExpanded?: boolean;
  /** Скрыть поиск (компактные места вроде шапки диалога). */
  hideSearch?: boolean;
  className?: string;
}

/**
 * Сетка чатов с правилом «два рекомендованных + Показать все (N)».
 *
 * Единственная реализация списка чатов: диалог внешнего чата, мастер настройки,
 * «Пайплайны», мастера Библии и стиля. Свёрнутый вид всегда содержит текущий
 * выбранный чат (`getCollapsedChats`), поиск раскрывает обе группы доступности.
 */
export const ExternalChatCards: React.FC<ExternalChatCardsProps> = ({
  agentId,
  selectedChatId,
  onSelect,
  title,
  defaultExpanded = false,
  hideSearch = false,
  className,
}) => {
  const [showAll, setShowAll] = useState(defaultExpanded);
  const [filter, setFilter] = useState('');

  const chats = useMemo(
    () => getExternalChatLinks(agentId, selectedChatId),
    [agentId, selectedChatId]
  );

  const filteredChats = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return chats;
    return chats.filter(chat => `${chat.name} ${chat.ownerCountry}`.toLowerCase().includes(query));
  }, [chats, filter]);

  const expanded = showAll || filter.trim().length > 0;
  const collapsedChats = useMemo(
    () =>
      filter.trim().length > 0
        ? filteredChats.slice(0, RECOMMENDED_CHATS_COLLAPSED_COUNT)
        : getCollapsedChats(agentId, selectedChatId),
    [agentId, filteredChats, filter, selectedChatId]
  );
  const chatsByAvailability = useMemo(
    () => splitChatsByAvailability(filteredChats),
    [filteredChats]
  );

  return (
    <div
      className={cn(
        'space-y-2 rounded-2xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40',
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          {title ?? 'Рекомендованные чаты'}
        </p>
        <button
          type="button"
          onClick={() => setShowAll(prev => !prev)}
          data-testid="external-chat-cards-toggle"
          className="flex shrink-0 items-center gap-1 rounded-lg text-2xs font-medium text-primary transition-colors hover:text-primary dark:text-primary"
        >
          {expanded ? (
            <>
              Свернуть <ChevronUp className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              Показать все ({chats.length}) <ChevronDown className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>

      {!hideSearch && (
        <Input
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Поиск по чату или стране…"
          className="h-8 rounded-xl text-xs"
        />
      )}

      {filteredChats.length === 0 ? (
        <p className="py-3 text-center text-2xs text-muted-foreground">
          Ничего не найдено — измените запрос.
        </p>
      ) : expanded ? (
        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1 scrollbar-soft">
          {CHAT_GROUPS.map(group => {
            const groupChats = chatsByAvailability[group.availability];
            if (groupChats.length === 0) return null;
            return (
              <div key={group.availability} className="space-y-1.5">
                <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground dark:text-muted-foreground">
                  {group.label} ({groupChats.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {groupChats.map(chat => (
                    <ChatCard
                      key={chat.id}
                      chat={chat}
                      isActive={chat.id === selectedChatId}
                      onSelect={onSelect}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2" data-testid="external-chat-cards-collapsed">
          {collapsedChats.map(chat => (
            <ChatCard
              key={chat.id}
              chat={chat}
              isActive={chat.id === selectedChatId}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
};
