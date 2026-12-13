import React, { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Loader2, MessageSquare, Sparkles } from 'lucide-react';
import { ModalShell } from '../../ui/modal-shell';
import { Button } from '../../ui/button';
import { ChatPromptBlock } from '../../external/ChatPromptBlock';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { SegmentedControl } from '../../ui/segmented-control';
import { ExternalChatCards } from '../../external/ExternalChatCards';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat, isChatLink } from '../../../data/externalChats';
import { getString, setString } from '../../../utils/localStore';
import { STORAGE_KEYS } from '../../../utils/storageKeys';
import type { Book, BookKind } from '../../../types/book';
import {
  DEFAULT_IDEA_GROUPS,
  hasBookIdeaContent,
  type BookIdeaApplyGroups,
  type BookIdeaNormalization,
  type BookIdeaValue,
} from '../../../utils/bookIdea';
import {
  buildBookIdeaExternalPrompt,
  runBookIdeaInventor,
  type BookIdeaInput,
} from '../../../agents/runner';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { estimateTokensForExternal } from '../../../utils/externalPrompt';
import { sessionOrDefaultChannel } from '../../../utils/launchChannel';
import { getErrorMessage } from '../../../utils/errors';
import { reportError } from '../../../utils/errorReporter';
import { showSuccess } from '../../../utils/toast';
import { BookIdeaPreview } from './BookIdeaPreview';
import { BookIdeaAnswerField } from './BookIdeaAnswerField';
import { Note } from '../../ui/note';

/** Канал ответа: API-провайдер или бесплатный внешний чат. */
type IdeaChannel = 'api' | 'external';

export interface BookIdeaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Гипотетическая книга мастера: агенту нужны промпт и маршрут модели. */
  book: Book;
  /** Эффективные жанры Библиотеки: рамка промпта и фильтр ответа. */
  knownGenres: string[];
  /** Что автор уже выбрал в мастере — идея не должна этому противоречить. */
  current: { title?: string; genres?: string[]; kind?: BookKind };
  /** Применить идею по отмеченным группам. */
  onApply: (value: BookIdeaValue, groups: BookIdeaApplyGroups) => void;
}

/**
 * Диалог «Придумать с ИИ» в мастере настройки книги.
 *
 * Три состояния одного экрана: запрос и канал → ответ модели → проверенное
 * превью. Каналы равноправны: API зовёт мета-агента `bookIdeaInventor`, внешний
 * чат получает **тот же** промпт (system + user) и возвращает JSON вручную.
 * Оба пути проходят одну нормализацию (`normalizeBookIdea`), поэтому «мусорный»
 * ответ не попадает в мастер молча: исправления видны чипами, а применение
 * возможно только для непустого результата. В канале внешнего чата внизу живёт
 * справочник чатов со ссылкой «Открыть»: он помогает выбрать сервис, но шагом
 * воронки не является (то же место, что в диалоге внешнего этапа).
 */
export const BookIdeaDialog: React.FC<BookIdeaDialogProps> = ({
  open,
  onOpenChange,
  book,
  knownGenres,
  current,
  onApply,
}) => {
  const activeConfig = useSettingsStore(state => state.getActiveConfig)();
  const hasKey = useSettingsStore(state => state.hasKeyForProvider)(activeConfig.provider);

  const [request, setRequest] = useState('');
  const [channel, setChannel] = useState<IdeaChannel>('api');
  // Чат — тот же избранный, что и в остальных внешних каналах: обёртка промпта
  // собирается под конкретный сервис, а «Открыть» ведёт в него же.
  const [chatId, setChatId] = useState(
    () => getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID
  );
  const [response, setResponse] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BookIdeaNormalization | null>(null);
  const [groups, setGroups] = useState<BookIdeaApplyGroups>(DEFAULT_IDEA_GROUPS);

  // Каждое открытие начинается с чистого листа: предыдущая идея — не черновик.
  useEffect(() => {
    if (!open) return;
    setRequest('');
    setResponse('');
    setError(null);
    setResult(null);
    setGroups(DEFAULT_IDEA_GROUPS);
    // Канал — от шва: сегмент рабочей зоны, иначе «Канал по умолчанию».
    // «Молча в API» не ходим: ключа нет — API просто не предложится.
    const store = useSettingsStore.getState();
    const wantsApi = sessionOrDefaultChannel() === 'api';
    setChannel(wantsApi && store.hasKeyForProvider(store.getActiveConfig().provider) ? 'api' : 'external');
  }, [open]);

  const input = useMemo<BookIdeaInput>(
    () => ({ request, current, knownGenres }),
    [request, current, knownGenres]
  );

  const externalPrompt = useMemo(
    () => buildBookIdeaExternalPrompt(input, book, chatId),
    [input, book, chatId]
  );
  const promptTokens = useMemo(
    () => estimateTokensForExternal(externalPrompt.prompt),
    [externalPrompt.prompt]
  );

  const selectedChat = getExternalChat(chatId);
  const canOpenChat = isChatLink(selectedChat);

  const handleChatChange = (id: string) => {
    setChatId(id);
    setString(STORAGE_KEYS.externalFavoriteChat, id);
  };

  const toggleGroup = (id: keyof BookIdeaApplyGroups, next: boolean) =>
    setGroups(prev => ({ ...prev, [id]: next }));

  const anyGroup =
    groups.idea || groups.audience || groups.volume || groups.style || groups.brief;
  const canApply = result !== null && anyGroup && hasBookIdeaContent(result.value);

  /**
   * Смена канала: результат другого канала к новому ответу не относится. Иначе
   * ответ API применялся бы как ответ чата (и наоборот), а кнопка «Применить»
   * оставалась бы живой без нового ответа.
   */
  const handleChannelChange = (next: IdeaChannel) => {
    if (next === channel) return;
    setChannel(next);
    setResponse('');
    setResult(null);
    setError(null);
  };

  const handleGenerate = async () => {
    if (generating || !hasKey) return;
    setGenerating(true);
    // Прежний результат гасим до запроса: при ошибке он не должен оставаться
    // «применяемым» — интерфейс показывал бы старую идею как новую.
    setResult(null);
    setError(null);
    try {
      const parsed = await runBookIdeaInventor(input, book);
      setResult(parsed);
    } catch (caught) {
      // Диалог — инлайн: тост-дубль не нужен (`silent`).
      reportError(caught, 'wizard.bookIdea', { silent: true });
      setError(getErrorMessage(caught) || 'Не удалось получить идею от модели');
    } finally {
      setGenerating(false);
    }
  };

  // Разбор ответа чата — общий с остальными каналами: авторазбор по вставке и
  // после паузы набора плюс кнопка «Разобрать заново» (см. `BookIdeaAnswerField`).
  const handleParsed = (parsed: BookIdeaNormalization) => {
    setError(null);
    setResult(parsed);
  };

  const handleApply = () => {
    if (!result || !canApply) return;
    onApply(result.value, groups);
    onOpenChange(false);
    showSuccess('Мастер заполнен — проверьте поля');
  };

  const footer = (
    <>
      <Button
        variant="ghost"
        onClick={() => onOpenChange(false)}
        className="rounded-xl text-xs text-muted-foreground"
      >
        Отмена
      </Button>
      <Button
        onClick={handleApply}
        disabled={!canApply}
        data-testid="book-idea-apply"
        className="gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
      >
        <Check className="h-3.5 w-3.5" /> Применить
      </Button>
    </>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<Sparkles className="h-5 w-5" />}
      title="Придумать с ИИ"
      description="Идея для мастера: название, жанры, аудитория, объём и профиль стиля — с проверкой на согласованность"
      footer={footer}
      bodyClassName="space-y-4 p-6"
    >
      {/* 1. Запрос */}
      <section className="space-y-1.5">
        <Label htmlFor="book-idea-request" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
          Что придумать?
        </Label>
        <Textarea
          id="book-idea-request"
          data-testid="book-idea-request"
          value={request}
          onChange={event => setRequest(event.target.value)}
          rows={3}
          placeholder="Например: мрачное городское фэнтези про архивариуса, который слышит книги"
          className="resize-none rounded-2xl text-xs"
        />
        <p className="text-2xs leading-snug text-muted-foreground">
          Необязательно: без запроса идея придумывается с нуля. Уже выбранные название и жанры
          передаются как рамка — идея не будет им противоречить.
        </p>
      </section>

      {/* 2. Канал */}
      <div className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40 sm:flex-row sm:items-center sm:justify-between">
        <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
          <Sparkles className="h-3.5 w-3.5 text-primary" /> Канал ответа
        </span>
        <SegmentedControl
          value={channel}
          onChange={handleChannelChange}
          ariaLabel="Канал ответа для идеи"
          size="sm"
          options={[
            {
              id: 'api',
              label: 'API',
              icon: <Sparkles className="h-3.5 w-3.5" />,
              testId: 'book-idea-channel-api',
            },
            {
              id: 'external',
              label: 'Внешний чат',
              icon: <MessageSquare className="h-3.5 w-3.5" />,
              testId: 'book-idea-channel-external',
            },
          ]}
        />
      </div>

      {channel === 'api' ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
            {hasKey ? (
              <>
                Провайдер:{' '}
                <span className="font-semibold uppercase">{activeConfig.provider}</span> · модель{' '}
                <span className="font-mono">{activeConfig.config.model}</span>
              </>
            ) : (
              'Нужен ключ API активного провайдера — или переключитесь на внешний чат (бесплатно).'
            )}
          </p>
          <Button
            size="sm"
            onClick={handleGenerate}
            disabled={generating || !hasKey}
            data-testid="book-idea-generate"
            className="shrink-0 gap-1.5 rounded-xl text-xs"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {generating ? 'Придумываю…' : 'Придумать'}
          </Button>
        </div>
      ) : (
        <section className="space-y-2">
          <ChatPromptBlock
            prompt={externalPrompt.prompt}
            tokens={promptTokens}
            testId="book-idea-prompt-block"
            promptTestId="book-idea-prompt"
            copyTestId="book-idea-copy"
          />
          <BookIdeaAnswerField
            response={response}
            onResponseChange={setResponse}
            result={result}
            onParsed={handleParsed}
            knownGenres={knownGenres}
          />
        </section>
      )}

      {error && (
        <Note tone="problem" testId="book-idea-error">
          <span className="min-w-0 break-words">{error}</span>
        </Note>
      )}

      {result && (
        <BookIdeaPreview
          result={result}
          groups={groups}
          onToggleGroup={toggleGroup}
          current={current}
        />
      )}

      {/* Справочник чатов — внизу, как в диалоге внешнего этапа: он помогает
          выбрать сервис и открыть его, но шагом воронки не является. */}
      {channel === 'external' && (
        <section className="space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300">
              <MessageSquare className="h-3.5 w-3.5 text-primary" /> Чат для идеи
            </span>
            {canOpenChat ? (
              <Button
                variant="outline"
                size="sm"
                asChild
                className="gap-1.5 rounded-xl text-2xs"
              >
                <a
                  href={selectedChat.url}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="book-idea-open-chat"
                >
                  Открыть {selectedChat.name}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled className="gap-1.5 rounded-xl text-2xs">
                {selectedChat.name} — только приложение
              </Button>
            )}
          </div>
          <ExternalChatCards
            agentId="bookIdeaInventor"
            selectedChatId={chatId}
            onSelect={handleChatChange}
            title={`Справочник чатов для «${externalPrompt.agentName}»`}
          />
        </section>
      )}
    </ModalShell>
  );
};
