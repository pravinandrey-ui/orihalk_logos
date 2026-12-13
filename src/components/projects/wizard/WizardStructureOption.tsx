/**
 * «Структура книги» на шаге «Запуск» — с каналом, как у любого другого агента.
 *
 * Раньше «Архитектор книги» был единственным агентом без чат-канала: без ключа
 * мастер молча создавал книгу из одной главы. Правило канала одно на всё
 * приложение (`resolveDefaultStageChannel` — стартовое значение, в книгу выбор не
 * пишется), поэтому здесь та же связка: сегмент канала, промпт для чата и разбор
 * ответа **тем же парсером**, что у API-пути (`parseBookStructureText` /
 * `parseCollectionStructureText`).
 *
 * Сборщик промпта тоже общий с API (`buildBookArchitectUserPrompt` и
 * `buildCollectionArchitectUserPrompt`): два текста разошлись бы в требованиях к
 * ответу, и чат начал бы присылать структуру, которую парсер не понимает.
 */
import { useMemo, useState, type FC } from 'react';
import { ExternalLink, Wand2 } from 'lucide-react';
import type { Book, BookKind } from '../../../types/book';
import type { CreativeBrief } from '../../../types/creativeBrief';
import type { CollectionStoryOutline } from '../../../agents/collectionOutlineSchema';
import { Button } from '../../ui/button';
import { ChatPromptBlock } from '../../external/ChatPromptBlock';
import { Textarea } from '../../ui/textarea';
import { Note } from '../../ui/note';
import { SegmentedControl } from '../../ui/segmented-control';
import {
  buildBookArchitectExternalPrompt,
  buildCollectionArchitectExternalPrompt,
  parseBookStructureText,
  parseCollectionStructureText,
} from '../../../agents/runner';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat, isChatLink } from '../../../data/externalChats';
import { getString } from '../../../utils/localStore';
import { STORAGE_KEYS } from '../../../utils/storageKeys';
import { useAutoParse } from '../../../hooks/useAutoParse';

/** Разобранная в чате структура: главы книги либо рассказы сборника. */
export interface StructureChatResult {
  outline: { title: string; plan: string }[] | null;
  collection: CollectionStoryOutline[] | null;
}

export interface WizardStructureOptionProps {
  kind: BookKind;
  /** Книга-заготовка: из неё собирается промпт (стиль, бриф, аудитория). */
  book: Book;
  creativeBrief: CreativeBrief | null;
  chapterCount: number;
  storyCount: number;
  chaptersPerStory: number;
  hasKey: boolean;
  channel: 'api' | 'external';
  onChannelChange: (channel: 'api' | 'external') => void;
  chatResult: StructureChatResult | null;
  /**
   * Разобранный результат чата или `null`, если ответ перестал разбираться:
   * старый разбор нельзя оставлять в мастере — счётчик «Готово глав: N из M»
   * иначе показывает структуру, которой в ответе уже нет.
   */
  onChatResult: (result: StructureChatResult | null) => void;
}

export const WizardStructureOption: FC<WizardStructureOptionProps> = ({
  kind,
  book,
  creativeBrief,
  chapterCount,
  storyCount,
  chaptersPerStory,
  hasKey,
  channel,
  onChannelChange,
  chatResult,
  onChatResult,
}) => {
  const [answer, setAnswer] = useState('');
  const isCollection = kind === 'collection';

  // Набор промптов выбирается по типу произведения, а книга-заготовка мастера
  // может прийти без `kind` — подставляем явно, иначе сборник получит книжный
  // промпт архитектора.
  const structureBook = useMemo<Book>(() => ({ ...book, kind }), [book, kind]);

  const externalPrompt = useMemo(
    () =>
      isCollection
        ? buildCollectionArchitectExternalPrompt(structureBook, storyCount, chaptersPerStory)
        : buildBookArchitectExternalPrompt(structureBook, chapterCount),
    [isCollection, structureBook, storyCount, chaptersPerStory, chapterCount]
  );

  const { parsed, pending, parseNow, handlePaste } = useAutoParse<StructureChatResult | null>({
    text: answer,
    parse: text => {
      if (isCollection) {
        const collection = parseCollectionStructureText(text, storyCount, chaptersPerStory);
        return collection ? { outline: null, collection } : null;
      }
      const outline = parseBookStructureText(text, chapterCount);
      return outline ? { outline, collection: null } : null;
    },
    // В том числе `null`: текст правят — и прежний разбор перестаёт быть правдой.
    onParsed: value => onChatResult(value),
  });

  const chat = getExternalChat(
    getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID
  );
  const canOpenChat = isChatLink(chat);

  const doneCount = chatResult
    ? isCollection
      ? (chatResult.collection?.length ?? 0)
      : (chatResult.outline?.length ?? 0)
    : 0;
  const planCount = isCollection ? storyCount : chapterCount;
  const unit = isCollection ? 'рассказов' : 'глав';

  return (
    <div className="space-y-2">
      {/* Переключателя «генерировать структуру» здесь больше нет: решение живёт
          на шаге «Способ плана». Этот блок отвечает только за канал сборки. */}
      <div className="space-y-2">
          <p className="text-2xs leading-snug text-muted-foreground">
            {creativeBrief
              ? 'Названия и планы всех глав даст модель; замысел из чата уйдёт в её контекст, чтобы главы остались согласованными с брифом.'
              : 'Модель предложит названия и планы всех глав — их можно будет поправить в книге.'}
          </p>
          {channel === 'api' && !hasKey && (
            <p className="text-2xs leading-snug text-warning dark:text-warning">
              Для названий нужен API-ключ — выберите «Внешний чат» или книга создастся без структуры.
            </p>
          )}
          <SegmentedControl
            value={channel}
            onChange={onChannelChange}
            ariaLabel="Канал архитектора книги"
            size="sm"
            options={[
              { id: 'api' as const, label: 'API', testId: 'wizard-structure-channel-api' },
              {
                id: 'external' as const,
                label: 'Внешний чат',
                testId: 'wizard-structure-channel-external',
              },
            ]}
          />

          {channel === 'external' && (
            <div
              data-testid="structure-chat-assist"
              className="space-y-2 rounded-xl bg-zinc-50 p-2.5 dark:bg-zinc-800/40"
            >
              <ChatPromptBlock
                prompt={externalPrompt.prompt}
                testId="structure-chat-prompt-block"
                promptTestId="structure-chat-prompt"
                copyTestId="structure-chat-copy"
                actions={
                  canOpenChat ? (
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
                        data-testid="structure-chat-open"
                      >
                        Открыть {chat.name}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                  ) : (
                    <span className="text-2xs text-muted-foreground">
                      {chat.name} — только приложение
                    </span>
                  )
                }
              />

              <Textarea
                value={answer}
                onPaste={handlePaste}
                onChange={event => setAnswer(event.target.value)}
                rows={4}
                placeholder="Вставьте ответ из чата — он разберётся сам"
                data-testid="structure-chat-answer"
                className="resize-y rounded-xl font-mono text-2xs leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  variant={pending ? 'default' : 'outline'}
                  size="sm"
                  onClick={parseNow}
                  data-testid="structure-chat-parse"
                  className="h-7 gap-1.5 rounded-lg text-2xs"
                >
                  <Wand2 className="h-3.5 w-3.5" /> {parsed ? 'Разобрать заново' : 'Разобрать'}
                </Button>
                <span
                  data-testid="structure-chat-status"
                  aria-live="polite"
                  className={`text-2xs leading-snug ${doneCount > 0 ? 'text-success dark:text-success' : 'text-muted-foreground'}`}
                >
                  {doneCount > 0
                    ? `Готово ${unit}: ${doneCount} из ${planCount}`
                    : 'Ответ пока не разбирается — нужен JSON по формату промпта.'}
                </span>
              </div>

              {parsed && doneCount === 0 && (
                <Note tone="attention" testId="structure-chat-unparsed">
                  Не удалось разобрать структуру. Нужен JSON с главами (или нумерованный список
                  глав) — проверьте, что ответ целиком вставлен в поле.
                </Note>
              )}
            </div>
          )}
      </div>
    </div>
  );
};
