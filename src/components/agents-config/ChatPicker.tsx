import React, { useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { CatalogBrowser } from '../pickers/CatalogBrowser';
import type { CatalogItemBase, CatalogShelf } from '../pickers/types';
import { getExternalChatLinks } from '../../utils/externalPrompt';
import { formatTokens } from '../../utils/tokenFormat';
import { Bot, Check, ChevronDown, ExternalLink, Globe, MessageSquare } from 'lucide-react';
import type { PromptTarget } from '../../types/promptWorkshop';
import type { ExternalChat } from '../../data/externalChats';
import { isChatLink } from '../../data/externalChats';
import { promptTargetKey } from './chatPickerTargets';
import { catalogRowClass } from '../ui/selection';
import { cn } from '@/lib/utils';

/**
 * Цель шаблона обёртки: глобальный, конкретный чат или переопределение под
 * агента (тип живёт в `types/promptWorkshop.ts` — он же часть deep-link'а в
 * «Промпт-мастерскую»). Порядок разрешения шаблона — per-agent → per-chat →
 * global → default.
 */

export interface ChatPickerAgent {
  id: string;
  name: string;
  builtIn: boolean;
}

interface ChatPickerProps {
  value: PromptTarget;
  onChange: (target: PromptTarget) => void;
  /** Встроенные и свои агенты (без служебных) — для полки «Агенты». */
  agents: ChatPickerAgent[];
  /** Подпись выбранной цели. */
  label: string;
  testId?: string;
}

/** Запись списка: глобальный шаблон, чат или агент. */
interface TargetItem extends CatalogItemBase {
  kind: 'global' | 'chat' | 'agent';
  /** Что ищем: имя, страна владельца и заметка каталога. */
  search: string;
  chat?: ExternalChat;
  agent?: ChatPickerAgent;
}

/**
 * Выбор «Шаблон для» — тот же каталог, что у жанров и манер: полки, поиск,
 * список слева и панель справа.
 *
 * Раньше это была модалка на `cmdk` с длинными подсказками в подписях строк:
 * «нужен прокси» и «бесплатно» приходилось втискивать в одну строку, а что
 * копировать в выбранный чат — не говорилось вовсе. Теперь строка отвечает «что
 * это», панель — «как этим пользоваться»: заметка каталога, доступность, языки,
 * бесплатный тариф, ориентировочный лимит ответа, «лучше всего работает с»,
 * ссылка «Открыть чат» и подсказка, что копировать.
 *
 * Цена решения: стрелки/Enter от `Command` больше не работают — строки стали
 * кнопками, навигация Tab/Shift+Tab. Для ~30 чатов и ~7 агентов это приемлемо,
 * а поиск остался.
 */
export const ChatPicker: React.FC<ChatPickerProps> = ({
  value,
  onChange,
  agents,
  label,
  testId = 'external-prompt-target',
}) => {
  const [open, setOpen] = useState(false);

  // Полный список: любимый/подходящий агенту чат идёт первым, доступные без
  // прокси — раньше требующих прокси (порядок решает `getExternalChatLinks`).
  const orderedChats = useMemo(
    () =>
      getExternalChatLinks(
        value.kind === 'agent' ? value.agentId : undefined,
        value.kind === 'chat' ? value.chatId : undefined
      ),
    [value]
  );

  const globalItem: TargetItem = {
    id: 'global',
    label: 'Глобальный шаблон',
    kind: 'global',
    search: 'Глобальный шаблон все чаты',
  };

  const chatItems = useMemo<TargetItem[]>(
    () =>
      orderedChats.map(chat => ({
        id: chat.id,
        label: chat.name,
        kind: 'chat',
        search: `${chat.name} ${chat.ownerCountry} ${chat.note} ${chat.availability === 'ru' ? 'доступно напрямую' : 'нужен прокси'}`,
        hint: `${chat.ownerCountry} · ${chat.availability === 'ru' ? 'открывается напрямую' : 'нужен прокси'}`,
        chat,
      })),
    [orderedChats]
  );

  const agentItems = useMemo<TargetItem[]>(
    () =>
      agents.map(agent => ({
        id: agent.id,
        label: agent.name,
        kind: 'agent',
        search: `${agent.name} ${agent.builtIn ? 'встроенный' : 'свой'} агент`,
        hint: agent.builtIn ? 'Переопределение под агента' : 'Свой агент',
        agent,
      })),
    [agents]
  );

  const shelves: Array<CatalogShelf<TargetItem>> = [
    // Глобальная строка остаётся первой и выглядит как обычная строка списка.
    { id: 'chats', label: 'Чаты', items: [globalItem, ...chatItems] },
    ...(agentItems.length > 0 ? [{ id: 'agents', label: 'Агенты', items: agentItems }] : []),
  ];

  const isActive = (item: TargetItem) => {
    if (item.kind === 'global') return promptTargetKey({ kind: 'global' }) === promptTargetKey(value);
    if (item.kind === 'chat') {
      return promptTargetKey({ kind: 'chat', chatId: item.id }) === promptTargetKey(value);
    }
    return promptTargetKey({ kind: 'agent', agentId: item.id }) === promptTargetKey(value);
  };

  const select = (item: TargetItem) => {
    if (item.kind === 'global') onChange({ kind: 'global' });
    else if (item.kind === 'chat') onChange({ kind: 'chat', chatId: item.id });
    else onChange({ kind: 'agent', agentId: item.id });
    setOpen(false);
  };

  const agentName = (id: string) => agents.find(agent => agent.id === id)?.name ?? id;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        data-testid={testId}
        onClick={() => setOpen(true)}
        className="h-9 w-full justify-between gap-2 rounded-xl text-xs font-normal"
      >
        <span className="flex min-w-0 items-center gap-2">
          {value.kind === 'global' ? (
            <Globe className="h-3.5 w-3.5 shrink-0 text-primary" />
          ) : value.kind === 'agent' ? (
            <Bot className="h-3.5 w-3.5 shrink-0 text-primary" />
          ) : (
            <MessageSquare className="h-3.5 w-3.5 shrink-0 text-primary" />
          )}
          <span className="truncate">{label}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </Button>

      <ModalShell
        open={open}
        onOpenChange={setOpen}
        size="lg"
        title="Шаблон для"
        description="Глобальный шаблон, конкретный чат или переопределение под агента."
        bodyClassName="p-4"
      >
        <CatalogBrowser<TargetItem>
          shelves={shelves}
          searchFields={item => [item.label, item.search]}
          searchPlaceholder="Поиск чата или агента…"
          searchTestId="chat-picker-input"
          searchAriaLabel="Поиск чата или агента"
          listTestId="chat-picker-list"
          detailTestId="chat-picker-detail"
          listClassName="space-y-1 sm:max-h-[50vh]"
          detailPlaceholder="Наведите чат — что это, как открыть и что копировать."
          renderRow={(item, state) => {
            const active = isActive(item);
            return (
              <div
                data-testid={`chat-picker-row-${item.id}`}
                className={cn(
                  'flex items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-colors',
                  catalogRowClass(state.focused, false)
                )}
              >
                <button
                  type="button"
                  onClick={() => select(item)}
                  className="flex min-w-0 flex-1 flex-col items-start text-left"
                  data-testid={
                    item.kind === 'global'
                      ? 'prompt-target-global'
                      : item.kind === 'chat'
                        ? `prompt-target-chat-${item.id}`
                        : `prompt-target-agent-${item.id}`
                  }
                >
                  <span className="flex w-full min-w-0 items-center gap-1.5">
                    {item.kind === 'agent' ? (
                      <Bot className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                    ) : item.kind === 'global' ? (
                      <Globe className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
                    ) : (
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    )}
                    <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-50">
                      {item.label}
                    </span>
                    {item.kind === 'chat' && item.chat?.availability === 'restricted' && (
                      <Badge variant="warning" size="sm">
                        нужен прокси
                      </Badge>
                    )}
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />}
                  </span>
                  <span className="w-full truncate text-2xs leading-snug text-muted-foreground">
                    {item.kind === 'global'
                      ? 'Для всех чатов, если нет переопределения'
                      : item.hint}
                  </span>
                </button>
              </div>
            );
          }}
          renderDetail={item => {
            if (item.kind === 'global') {
              return (
                <div className="space-y-2">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    Глобальный шаблон
                  </span>
                  <p className="text-2xs leading-snug text-muted-foreground">
                    Обёртка промпта для всех чатов сразу. Переопределение под конкретный чат или
                    агента главнее — они применяются первыми.
                  </p>
                </div>
              );
            }
            if (item.kind === 'agent' || !item.chat) {
              return (
                <div className="space-y-2">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {item.label}
                  </span>
                  <p className="text-2xs leading-snug text-muted-foreground">
                    {item.agent?.builtIn
                      ? 'Переопределение под этого агента: применяется раньше шаблона чата.'
                      : 'Свой агент: шаблон работает только для него.'}
                  </p>
                </div>
              );
            }
            const chat = item.chat;
            const directly = chat.availability === 'ru';
            return (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                    {chat.name}
                  </span>
                  <Badge variant={directly ? 'success' : 'warning'} size="sm">
                    {directly ? 'открывается напрямую' : 'нужен прокси'}
                  </Badge>
                </div>

                <p className="text-2xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {chat.note}
                </p>

                <dl className="space-y-1 text-2xs leading-snug">
                  <div className="flex gap-2">
                    <dt className="w-[74px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">
                      Языки
                    </dt>
                    <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
                      {chat.languages.join(', ')}
                      {chat.russianInterface ? ' · русский интерфейс' : ' · без русского интерфейса'}
                    </dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-[74px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">
                      Тариф
                    </dt>
                    <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
                      {chat.freeTier ? 'есть бесплатный' : 'только платный'}
                    </dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-[74px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">
                      Лимит ответа
                    </dt>
                    <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
                      {chat.outputTokenLimit
                        ? `≈ ${formatTokens(chat.outputTokenLimit)} токенов`
                        : 'неизвестен — длинная глава может обрезаться'}
                    </dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-[74px] shrink-0 font-semibold text-zinc-700 dark:text-zinc-300">
                      Лучше всего
                    </dt>
                    <dd className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
                      {chat.bestFor.map(agentName).join(', ')}
                    </dd>
                  </div>
                </dl>

                <p className="rounded-xl bg-zinc-50 px-2.5 py-2 text-2xs leading-snug text-muted-foreground dark:bg-zinc-800/40">
                  Копировать нужно весь собранный промпт целиком, одним сообщением: обёртка уже
                  содержит и инструкцию, и задачу с контекстом.
                </p>

                {isChatLink(chat) ? (
                  <Button
                    variant="outline"
                    size="sm"
                    asChild
                    data-testid="chat-picker-open-chat"
                    className="h-8 gap-1.5 rounded-xl text-xs"
                  >
                    <a href={chat.url} target="_blank" rel="noreferrer">
                      Открыть чат <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                ) : (
                  <p className="text-2xs text-muted-foreground">
                    Открывается как приложение: {chat.url}
                  </p>
                )}
              </div>
            );
          }}
        />
      </ModalShell>
    </>
  );
};
