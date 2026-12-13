import React, { useState } from 'react';
import { ChevronDown, MessagesSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { ExternalChatCards } from './ExternalChatCards';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat } from '../../data/externalChats';

export interface ExternalChatSelectProps {
  value?: string;
  onValueChange: (chatId: string) => void;
  /** Агент, под которого сортируются рекомендации (любимый → bestFor → доступные). */
  agentId?: string;
  disabled?: boolean;
  /** Классы кнопки-триггера (по умолчанию — вид поля селекта). */
  className?: string;
  /** Подпись в шапке модалки-пикера. */
  title?: string;
  /** Не скрывать встроенный чат, пока открыт пикер (выбор из панели чата). */
  keepChatDock?: boolean;
  /** Сдвигать пикер влево от панели чата. */
  dockAware?: boolean;
}

/**
 * Выбор внешнего чата в одном месте: триггер в виде селекта и модалка с
 * правилом «два рекомендованных + Показать все (N)».
 *
 * Заменяет собой пять разных `Select` со всем реестром `EXTERNAL_CHATS` в
 * «Пайплайнах», мастере настройки, мастере стиля и импорте Библиотеки.
 */
export const ExternalChatSelect: React.FC<ExternalChatSelectProps> = ({
  value,
  onValueChange,
  agentId,
  disabled = false,
  className,
  title = 'Внешний чат',
  keepChatDock = false,
  dockAware = false,
}) => {
  const [open, setOpen] = useState(false);
  const selected = getExternalChat(value || DEFAULT_EXTERNAL_CHAT_ID);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-testid="external-chat-select-trigger"
        className={cn(
          'h-8 w-full justify-between gap-2 rounded-lg border-zinc-200 px-2.5 text-xs font-normal dark:border-zinc-700',
          className
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-full',
              selected.availability === 'ru' ? 'bg-success' : 'bg-zinc-400'
            )}
          />
          <span className="truncate">{selected.name}</span>
          {selected.availability === 'restricted' && (
            <span className="shrink-0 text-2xs text-muted-foreground">Прокси</span>
          )}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </Button>

      <ModalShell
        open={open}
        onOpenChange={next => setOpen(next)}
        size="lg"
        icon={<MessagesSquare className="h-5 w-5" />}
        title={title}
        keepChatDock={keepChatDock}
        dockAware={dockAware}
        description="Два рекомендованных чата; полный список — по кнопке «Показать все»"
        footer={
          <Button variant="ghost" className="rounded-xl" onClick={() => setOpen(false)}>
            Закрыть
          </Button>
        }
      >
        <ExternalChatCards
          agentId={agentId}
          selectedChatId={selected.id}
          onSelect={chatId => {
            onValueChange(chatId);
            setOpen(false);
          }}
          title={agentId ? 'Рекомендованные чаты для этапа' : 'Рекомендованные чаты'}
        />
      </ModalShell>
    </>
  );
};
