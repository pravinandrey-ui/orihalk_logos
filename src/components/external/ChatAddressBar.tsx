import React from 'react';
import { ARROW_RIGHT } from '../icons/semantics';
import { Button } from '../ui/button';
import { cn } from '@/lib/utils';

export interface ChatAddressBarProps {
  /** Текущий URL из `chat:state`; может меняться после редиректов. */
  url: string;
  /** Известный чат: адрес только для чтения; свой адрес редактируется. */
  isCustom?: boolean;
  /**
   * Черновик своего адреса. Не `null` — поле редактируется даже для известного
   * чата: так «Свой адрес…» открывает ввод, не ломая read-only режим.
   */
  draft?: string | null;
  onDraftChange?: (value: string) => void;
  onNavigate: (url: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

/**
 * Адресная строка встроенного браузера: у чатов из реестра показывает реальный
 * URL после редиректов и недоступна для правки; свой адрес и черновик — ввод.
 * Валидация и запрет loopback — в main.
 */
export const ChatAddressBar: React.FC<ChatAddressBarProps> = ({
  url,
  isCustom = false,
  draft = null,
  onDraftChange,
  onNavigate,
  inputRef,
}) => {
  const editable = isCustom || draft !== null;
  const value = draft !== null ? draft : url;
  const canGo = editable && Boolean(value.trim());

  return (
    <form
      data-testid="chat-address-form"
      className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border bg-background px-2"
      onSubmit={event => {
        event.preventDefault();
        if (canGo) onNavigate(value.trim());
      }}
    >
      <input
        ref={inputRef}
        value={value}
        readOnly={!editable}
        onChange={event => onDraftChange?.(event.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        data-testid="chat-address-input"
        aria-label="Адрес встроенного браузера"
        placeholder="https://…"
        className={cn(
          'h-7 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 font-mono text-2xs outline-none',
          'focus-visible:ring-1 focus-visible:ring-ring',
          !editable && 'cursor-default text-muted-foreground'
        )}
      />
      <Button
        type="submit"
        variant="ghost"
        size="icon-xs"
        aria-label="Перейти по адресу"
        title="Перейти"
        data-testid="chat-address-go"
        disabled={!canGo}
      >
        <ARROW_RIGHT className="h-3.5 w-3.5" />
      </Button>
    </form>
  );
};
