/**
 * «Адаптер промптов» в режиме внешнего чата.
 *
 * У служебного агента тот же выбор канала, что у этапа: API или чат. Здесь —
 * вторая половина: скопировать промпт, открыть чат, вставить ответ. Ответ
 * разбирается сам (`useAutoParse`) теми же схемами и тем же фильтром усечённых
 * промптов, что API-путь, поэтому результат двух каналов не отличается.
 *
 * Компонент общий для мастера и для диалога адаптации в книге: правило канала
 * одно, значит и разметка одна.
 */
import React, { useMemo, useState } from 'react';
import { ExternalLink, Wand2 } from 'lucide-react';
import { Button } from '../ui/button';
import { ChatPromptBlock } from '../external/ChatPromptBlock';
import { Textarea } from '../ui/textarea';
import { Note } from '../ui/note';
import { focusRingInsetClass } from '../ui/selection';
import { cn } from '@/lib/utils';
import type { Book } from '../../types/book';
import type { AgentConfig } from '../../types/agent';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat, isChatLink } from '../../data/externalChats';
import {
  buildPromptAdapterExternalPrompt,
  describeNonAdaptableAgents,
  filterAdaptableAgents,
  parseAdaptedPromptsText,
} from '../../agents/runner';
import type { PromptAdapterResult } from './PromptAdapterDiff';
import { getString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { useAutoParse } from '../../hooks/useAutoParse';

export interface PromptAdapterChatAssistProps {
  /** Книга (в мастере — гипотетическая): из неё собирается промпт. */
  book: Book;
  /** Выбранные для адаптации агенты — их ответ и разбирается. */
  agents: AgentConfig[];
  /** Режим правок по якорям: тот же, что выбран для API-канала. */
  patchMode?: boolean;
  /** Разобранные промпты: тот же результат, что вернул бы API. */
  result: PromptAdapterResult | null;
  onResult: (result: PromptAdapterResult) => void;
  className?: string;
}

/** Воронка «промпт → ответ» для Адаптера промптов. */
export const PromptAdapterChatAssist: React.FC<PromptAdapterChatAssistProps> = ({
  book,
  agents,
  patchMode = true,
  result,
  onResult,
  className,
}) => {
  const [answer, setAnswer] = useState('');

  // Адаптируемый состав: у агентов со строгой JSON-схемой промпт не
  // переписывается, поэтому их нет ни в промпте, ни в счёте «из скольких».
  // Раньше счёт шёл по всему списку этапов, и «Хранитель мира» каждый раз
  // попадал в «Пропущены» — то есть в ошибку канала, которой не было.
  const requested = useMemo(() => filterAdaptableAgents(agents), [agents]);
  const blockedNote = useMemo(() => describeNonAdaptableAgents(agents), [agents]);

  const externalPrompt = useMemo(
    () =>
      requested.length > 0
        ? buildPromptAdapterExternalPrompt(book, requested, { patchMode })
        : null,
    [book, requested, patchMode]
  );

  const { parsed, pending, parseNow, handlePaste } = useAutoParse({
    text: answer,
    parse: text => parseAdaptedPromptsText(text, requested),
    onParsed: onResult,
  });

  const chat = getExternalChat(
    getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID
  );
  const canOpenChat = isChatLink(chat);

  const done = result ? Object.keys(result).length : 0;
  const skipped = requested.filter(agent => !result?.[agent.id]).map(agent => agent.name);

  return (
    <div
      data-testid="adapter-chat-assist"
      className={cn(
        // `overflow-hidden`: шеврон шапки промпта не выходит за рамку карточки.
        'space-y-2 overflow-hidden rounded-xl border border-zinc-200/80 p-2.5 dark:border-zinc-800',
        className
      )}
    >
      {externalPrompt && (
        <ChatPromptBlock
          prompt={externalPrompt.prompt}
          testId="adapter-chat-prompt-block"
          promptTestId="adapter-chat-prompt"
          copyTestId="adapter-chat-copy"
          actions={
            <>
              {canOpenChat ? (
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="h-7 gap-1.5 rounded-lg text-2xs"
                >
                  <a
                    href={chat.url}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="adapter-chat-open"
                  >
                    Открыть {chat.name}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </Button>
              ) : (
                <span className="text-2xs text-muted-foreground">
                  {chat.name} — только приложение
                </span>
              )}
            </>
          }
        />
      )}

      {/* Счётчик — в теле, а не в шапке: в шапке он отнимал место у подписи
          «Промпт для чата» и сжимал её до «П…». */}
      <p
        data-testid="adapter-chat-agent-count"
        className="text-2xs leading-snug text-muted-foreground"
      >
        Агентов в промпте: {requested.length}
      </p>

      <Textarea
        value={answer}
        onPaste={handlePaste}
        onChange={event => setAnswer(event.target.value)}
        rows={4}
        placeholder="Вставьте JSON-ответ из чата — он разберётся сам"
        data-testid="adapter-chat-answer"
        // Контейнер assist прокручивается (или обрезает по рамке): фокус поля —
        // по внутреннему контуру, чтобы синяя обводка не срезалась.
        className={cn('resize-y rounded-xl font-mono text-2xs leading-relaxed', focusRingInsetClass)}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant={pending ? 'default' : 'outline'}
          size="sm"
          onClick={parseNow}
          data-testid="adapter-chat-parse"
          className="h-7 gap-1.5 rounded-lg text-2xs"
        >
          <Wand2 className="h-3.5 w-3.5" /> {parsed ? 'Разобрать заново' : 'Разобрать'}
        </Button>
        <span
          data-testid="adapter-chat-status"
          aria-live="polite"
          className={cn(
            'text-2xs leading-snug',
            done > 0 ? 'text-success dark:text-success' : 'text-muted-foreground'
          )}
        >
          {done > 0
            ? `Готово промптов: ${done} из ${requested.length}`
            : 'Ответ пока не разбирается — нужен JSON по шаблону промпта.'}
        </span>
      </div>

      {done > 0 && skipped.length > 0 && (
        /* Пропуск — не ошибка канала: в ответе может не быть пункта или промпт
           пришёл слишком коротким. API-путь умеет добирать таких агентов по
           одному, поэтому подсказка ведёт туда. */
        <Note tone="attention" testId="adapter-chat-skipped">
          Пропущены: {skipped.join(', ')} — в ответе их нет, правки не сошлись с текстом
          промпта или он вышел короче 80% исходного. Разберите ответ заново либо адаптируйте
          этих агентов через API: там сбойный агент повторяется отдельным запросом.
        </Note>
      )}

      {blockedNote && (
        /* Строгая схема — не сбой разбора: этих агентов нет в промпте вовсе,
           поэтому «пропущены» про них было бы неправдой. */
        <Note tone="note" testId="adapter-chat-blocked">
          {blockedNote}
        </Note>
      )}
    </div>
  );
};
