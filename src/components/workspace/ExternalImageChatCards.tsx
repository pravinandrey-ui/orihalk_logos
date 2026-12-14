/**
 * Карточки внешних чатов для изображений.
 *
 * Промпт уже собран в диалоге; здесь — куда его вставить. Выбор запоминается,
 * чтобы автор не искал один и тот же сервис заново. Свой адрес тоже можно
 * сохранить: тогда он появляется первым в списке.
 */
import React, { useMemo, useState } from 'react';
import { EXTERNAL_CHAT } from '../icons/semantics';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  DEFAULT_EXTERNAL_IMAGE_CHAT_ID,
  EXTERNAL_IMAGE_CHATS,
  getExternalImageChat,
  type ExternalImageChat,
} from '../../data/externalImageChats';
import { getString, setString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { cn } from '@/lib/utils';

interface ExternalImageChatCardsProps {
  selectedId: string;
  onSelect: (id: string) => void;
  /** Промпт уже в буфере: кнопка открывает выбранный чат. */
  onOpen: (url: string) => void;
}

function availabilityLabel(chat: ExternalImageChat): string {
  return chat.availability === 'ru' ? 'Доступно' : 'Нужен прокси/аккаунт';
}

export const ExternalImageChatCards: React.FC<ExternalImageChatCardsProps> = ({
  selectedId,
  onSelect,
  onOpen,
}) => {
  const [customUrl, setCustomUrl] = useState(() => getString(STORAGE_KEYS.externalImageCustomUrl) || '');
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState('');
  const selected = getExternalImageChat(selectedId) ?? getExternalImageChat(DEFAULT_EXTERNAL_IMAGE_CHAT_ID);
  const chats = useMemo(() => EXTERNAL_IMAGE_CHATS, []);
  const visibleChats = useMemo(() => {
    if (showAll) {
      const query = filter.trim().toLowerCase();
      return query
        ? chats.filter(chat => `${chat.name} ${chat.note}`.toLowerCase().includes(query))
        : chats;
    }
    const picked = new Set<string>();
    if (selected) picked.add(selected.id);
    for (const chat of chats) {
      if (picked.size >= 2) break;
      picked.add(chat.id);
    }
    return chats.filter(chat => picked.has(chat.id));
  }, [chats, filter, selected, showAll]);

  const saveCustom = () => {
    const value = customUrl.trim();
    setString(STORAGE_KEYS.externalImageCustomUrl, value);
    if (value) {
      onSelect('custom');
      setString(STORAGE_KEYS.externalFavoriteImageChat, 'custom');
    }
  };

  const openSelected = () => {
    const url = selectedId === 'custom' ? customUrl.trim() : selected?.url || '';
    if (!url) return;
    onOpen(url);
  };

  return (
    <div className="space-y-2 rounded-2xl border border-border bg-muted/20 p-3" data-testid="image-chat-cards">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-2xs font-semibold text-muted-foreground">
          Или сгенерировать в чате: скопируйте промпт и откройте сервис
        </p>
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1 rounded-lg text-2xs"
          onClick={openSelected}
          disabled={selectedId === 'custom' && !customUrl.trim()}
        >
          Открыть чат
          <EXTERNAL_CHAT className="h-3 w-3" />
        </Button>
      </div>

      {showAll ? (
        <Input
          value={filter}
          onChange={event => setFilter(event.target.value)}
          placeholder="Найти чат…"
          className="h-8 rounded-lg text-2xs"
          data-testid="image-chat-search"
        />
      ) : null}

      <div className="grid gap-1.5 sm:grid-cols-2">
        {visibleChats.map(chat => {
          const active = chat.id === selectedId;
          return (
            <button
              key={chat.id}
              type="button"
              onClick={() => {
                onSelect(chat.id);
                setString(STORAGE_KEYS.externalFavoriteImageChat, chat.id);
              }}
              className={cn(
                'rounded-xl border bg-card p-2 text-left transition-colors',
                active ? 'border-primary/40 ring-1 ring-primary/40' : 'border-border hover:border-primary/25'
              )}
              data-testid={`image-chat-${chat.id}`}
            >
              <span className="flex items-center justify-between gap-1">
                <span className="truncate text-2xs font-medium text-foreground">{chat.name}</span>
                <span className="flex shrink-0 gap-1">
                  {chat.freeTier ? <Badge variant="success" size="sm">Free</Badge> : null}
                  {chat.russianInterface ? <Badge variant="neutral" size="sm">RU</Badge> : null}
                </span>
              </span>
              <span className="mt-0.5 line-clamp-2 block text-2xs text-muted-foreground">
                {chat.note}
              </span>
              <span className="mt-0.5 block text-2xs text-muted-foreground">
                {availabilityLabel(chat)}
              </span>
            </button>
          );
        })}
      </div>

      <Button
        size="sm"
        variant="ghost"
        className="h-7 rounded-lg text-2xs"
        onClick={() => {
          setShowAll(value => !value);
          setFilter('');
        }}
        data-testid="image-chat-toggle"
      >
        {showAll ? 'Свернуть' : `Показать все (${chats.length})`}
      </Button>

      <div className="flex flex-wrap items-end gap-1.5">
        <label className="min-w-[200px] flex-1 space-y-1">
          <span className="text-2xs font-semibold text-muted-foreground">Свой адрес</span>
          <Input
            value={customUrl}
            onChange={event => setCustomUrl(event.target.value)}
            placeholder="https://…"
            className="h-8 rounded-lg text-2xs"
            data-testid="image-chat-custom-url"
          />
        </label>
        <Button size="sm" variant="outline" className="h-8 rounded-lg text-2xs" onClick={saveCustom}>
          Запомнить
        </Button>
      </div>
    </div>
  );
};
