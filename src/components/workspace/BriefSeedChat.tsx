/**
 * Воронка «Сеятеля из брифа» в режиме внешнего чата.
 *
 * Вынесена из `BriefSeedPanel` по шву «канал»: панель отвечает за предпросмотр и
 * применение структуры, а этот компонент — только за обмен с чатом (скопировать
 * промпт, открыть чат, вставить ответ). Ответ разбирается сам (`useAutoParse`)
 * тем же парсером, что и API-путь, поэтому разницы между каналами нет.
 */
import React, { useMemo, useState } from 'react';
import { ExternalLink, Wand2 } from 'lucide-react';
import { Button } from '../ui/button';
import { ChatPromptBlock } from '../external/ChatPromptBlock';
import { Textarea } from '../ui/textarea';
import { cn } from '@/lib/utils';
import type { Book } from '../../types/book';
import type { BriefSeed } from '../../utils/briefSeed';
import { getString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat, isChatLink } from '../../data/externalChats';
import { buildBriefSeederExternalPrompt, parseBriefSeedText } from '../../agents/runner';
import { useAutoParse } from '../../hooks/useAutoParse';

export interface BriefSeedChatProps {
  /** Книга для промпта: в мастере — гипотетическая, в книге — она сама. */
  book: Book;
  /** Целевое число глав: столько же, сколько уйдёт в API. */
  chapterCount: number;
  /** Разобранный сид (или `null`): панель показывает его в предпросмотре. */
  onSeed: (seed: BriefSeed | null) => void;
}

export const BriefSeedChat: React.FC<BriefSeedChatProps> = ({ book, chapterCount, onSeed }) => {
  const [answer, setAnswer] = useState('');
  const [seed, setSeed] = useState<BriefSeed | null>(null);

  // Промпт «Сеятеля» для чата: тот же, что уходит в API, — паритет каналов.
  const externalPrompt = useMemo(
    () => buildBriefSeederExternalPrompt(book, chapterCount),
    [book, chapterCount]
  );

  const { parsed, pending, parseNow, handlePaste } = useAutoParse({
    text: answer,
    parse: parseBriefSeedText,
    onParsed: next => {
      setSeed(next);
      onSeed(next);
    },
  });

  const chat = getExternalChat(
    getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID
  );
  const canOpenChat = isChatLink(chat);

  return (
    <div className="space-y-2 rounded-xl border border-zinc-200/80 p-2.5 dark:border-zinc-800">
      <ChatPromptBlock
        prompt={externalPrompt.prompt}
        testId="brief-seed-prompt-block"
        promptTestId="brief-seed-prompt"
        copyTestId="brief-seed-copy"
        actions={
          canOpenChat ? (
            <Button variant="outline" size="sm" asChild className="h-7 gap-1.5 rounded-lg text-2xs">
              <a
                href={chat.url}
                target="_blank"
                rel="noreferrer"
                data-testid="brief-seed-open-chat"
              >
                Открыть {chat.name}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
          ) : (
            <span className="text-2xs text-muted-foreground">{chat.name} — только приложение</span>
          )
        }
      />
      <Textarea
        value={answer}
        onPaste={handlePaste}
        onChange={event => setAnswer(event.target.value)}
        rows={4}
        placeholder="Вставьте JSON-ответ из чата — он разберётся сам"
        data-testid="brief-seed-answer"
        className="resize-y rounded-xl font-mono text-2xs leading-relaxed"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          variant={pending ? 'default' : 'outline'}
          size="sm"
          onClick={parseNow}
          data-testid="brief-seed-parse"
          className="h-7 gap-1.5 rounded-lg text-2xs"
        >
          <Wand2 className="h-3.5 w-3.5" /> {parsed ? 'Разобрать заново' : 'Разобрать'}
        </Button>
        <span
          data-testid="brief-seed-status-line"
          aria-live="polite"
          className={cn(
            'text-2xs leading-snug',
            seed ? 'text-success dark:text-success' : 'text-muted-foreground'
          )}
        >
          {seed
            ? `Распознано глав: ${seed.chapters.length}, линий: ${seed.plotLines.length}`
            : 'Ответ пока не разбирается — нужен JSON по формату промпта.'}
        </span>
      </div>
    </div>
  );
};
