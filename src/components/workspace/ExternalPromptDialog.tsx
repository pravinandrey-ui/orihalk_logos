import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Textarea } from '../ui/textarea';
import {
  AlertCircle,
  AlertTriangle,
  AppWindow,
  ArrowRight,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Info,
  MessagesSquare,
  Sparkles,
} from 'lucide-react';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useBookStore } from '../../stores/useBookStore';
import { useAgentConfig } from '../../stores/useAgentConfigs';
import { emitAppCommand } from '../../utils/commandBus';
import { estimateWordsToTokens } from '../../utils/chapterVolume';
import type { ChapterWordRange } from '../../types/book';
import { showError } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { setString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import {
  DEFAULT_EXTERNAL_CHAT_ID,
  getExternalChat,
  isChatLink,
} from '../../data/externalChats';
import {
  DEFAULT_EXTERNAL_PROMPT_TEMPLATE,
  buildExternalPrompt,
  estimateTokensForExternal,
  parseExternalResponse,
  type ExternalResponseFormat,
  type ParsedExternalResponse,
} from '../../utils/externalPrompt';
import { auditPrompts, detectPromptBlocks, type PromptSystemSource } from '../../utils/promptAudit';
import { getDesktopChatBridge } from '../../utils/desktopChat';
import { openExternalChat } from '../../utils/chatOpen';
import { useEmbeddedChatStore } from '../../stores/useEmbeddedChatStore';
import { useChatDockLayout } from '../../hooks/useChatDockLayout';
import { COLLAPSE } from '../icons/semantics';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { ChatPromptBlock } from '../external/ChatPromptBlock';
import { ExternalChatSelect } from '../external/ExternalChatSelect';
import { ExternalChatReference } from '../external/ExternalChatReference';
import { ExternalCritiqueNotes, StepHeader } from '../external/ExternalDialogParts';
import { ExternalPromptSections } from '../external/ExternalPromptSections';
import { ExternalResponsePreview } from '../external/ExternalResponsePreview';
import { PromptAuditBanner } from '../prompt/PromptAuditBanner';
import { SegmentedControl } from '../ui/segmented-control';
import { focusRingInsetClass } from '../ui/selection';
import { cn } from '@/lib/utils';

export interface ExternalPromptDialogProps {
  open: boolean;
  onClose: () => void;
  agentName: string;
  agentId: string;
  /** Системная инструкция агента — склеивается в диалоге под выбранный чат. */
  systemPrompt: string;
  /** Задача и контекст этапа — вторая половина того же промпта. */
  userPrompt: string;
  responseFormat: ExternalResponseFormat;
  defaultChatId?: string;
  /** Целевой объём главы — для бейджа и предупреждения о лимите чата. */
  wordRange?: ChapterWordRange;
  /** Количество замечаний «паспорта правок» (только ревизия). */
  critiqueCount?: number;
  /** Источники замечаний: «Критик», «Бета-читатель», «Непрерывность». */
  critiqueSources?: string[];
  /**
   * Причина, по которой этап пришёл во внешний чат (например, «нет ключа API»).
   * Показывается инлайн-баннером в шапке диалога вместо тоста: диалог уже
   * открыт, и тост справа внизу только мешает работе с текстом.
   */
  notice?: string;
  /**
   * Развёрнутый инлайн-блок вместо строки `notice`: пауза прогона объясняет, что
   * именно ждёт, и даёт решение прямо здесь (чекбокс, ссылка в настройки).
   */
  noticeNode?: React.ReactNode;
  /** Подпись кнопки применения: у служебных задач «Применить», у этапа — как есть. */
  applyLabel?: string;
  /**
   * Подпись второй CTA «применить и продолжить». `null` — кнопки нет: у
   * служебного агента нет следующего этапа пайплайна.
   */
  continueLabel?: string | null;
  /** `data-testid` модала для e2e; у разных задач он свой. */
  testId?: string;
  /**
   * Дополнительное действие слева от «Отмены»: у пошаговых задач это
   * «Пропустить» — без него единственным выходом было бы закрытие прохода.
   */
  extraActions?: React.ReactNode;
  /** `prompt` — ровно та строка, что ушла в чат (для метрик и журнала). */
  onApply: (
    parsed: ParsedExternalResponse,
    opts: { continuePipeline: boolean; prompt: string }
  ) => void;
  /**
   * Черновик ответа живёт вне диалога: если модал всё-таки закрылся, вставленный
   * текст не теряется. Пишем в ref, а не в состояние родителя, чтобы не
   * перерисовывать рабочую зону на каждый символ.
   */
  responseDraftRef?: React.MutableRefObject<string>;
}

/**
 * Ручной контур внешнего этапа пайплайна: пользователь копирует собранный промпт
 * в бесплатный чат, а ответ вставляет обратно. Диалог только собирает и разбирает
 * данные — запись в книгу живёт в `WritingWorkspace`.
 *
 * Воронка из двух шагов, и оба называются сами: **1 — скопируйте промпт**
 * (селектор чата и «Открыть» живут в шапке модала, «Скопировать» — над промптом),
 * **2 — вставьте ответ** (поле идёт сразу под первым шагом, без списка чатов
 * между ними). Справочник чатов уехал вниз и свёрнут по умолчанию
 * (`ExternalChatReference`): он помогает выбрать сервис, но не является шагом.
 */
export const ExternalPromptDialog: React.FC<ExternalPromptDialogProps> = ({
  open,
  onClose,
  agentName,
  agentId,
  systemPrompt,
  userPrompt,
  responseFormat,
  defaultChatId,
  wordRange,
  critiqueCount,
  critiqueSources,
  notice,
  noticeNode,
  applyLabel,
  continueLabel,
  testId,
  extraActions,
  onApply,
  responseDraftRef,
}) => {
  const [selectedChatId, setSelectedChatId] = useState(
    defaultChatId || DEFAULT_EXTERNAL_CHAT_ID
  );
  const [response, setResponse] = useState(() => responseDraftRef?.current ?? '');
  // Промпт целиком или по частям (инструкция агента / задача и контекст).
  const [promptView, setPromptView] = useState<'full' | 'sections'>('full');
  const [qwenRequestId, setQwenRequestId] = useState<string | null>(null);
  const [qwenNotice, setQwenNotice] = useState<string | null>(null);
  const qwenRequestRef = useRef<string | null>(null);

  const book = useBookStore(state => state.currentBook);
  const agentConfig = useAgentConfig(agentId, book);

  const selectedChat = getExternalChat(selectedChatId);
  const desktopChat = getDesktopChatBridge();
  const chatOpenMode = useSettingsStore(state => state.chatOpenMode);
  const dockExpanded = useEmbeddedChatStore(state => Boolean(state.chatId) && state.expanded);
  const { docked: dockDocked } = useChatDockLayout();
  const keepChatDock = Boolean(desktopChat) && dockDocked && dockExpanded;
  const dockAware = keepChatDock;

  useEffect(() => {
    const qwen = desktopChat?.qwen;
    if (!qwen) return;
    qwen.onEvent(event => {
      if (event.requestId !== qwenRequestRef.current) return;
      if (event.type === 'chunk') {
        setResponse(previous => {
          const next = previous + event.text;
          if (responseDraftRef) responseDraftRef.current = next;
          return next;
        });
        return;
      }
      qwenRequestRef.current = null;
      setQwenRequestId(null);
      if (event.type === 'done') {
        setQwenNotice('Qwen закончил ответ. Проверьте текст перед применением.');
        return;
      }
      setQwenNotice(event.message);
      showError(event.message);
    });
    return () => {
      qwen.onEvent(null);
      if (qwenRequestRef.current) qwen.cancel(qwenRequestRef.current);
      qwenRequestRef.current = null;
    };
  }, [desktopChat, responseDraftRef]);

  // Промпт собирается под ТЕКУЩИЙ выбранный чат: смена чата в шапке пересобирает
  // обёртку (per-agent → per-chat → глобальный → default) и подставляет имя чата —
  // ровно как боевой путь в `runner.runStage`.
  const getExternalPromptTemplate = useSettingsStore(state => state.getExternalPromptTemplate);
  // Шаблон читает сам `getExternalPromptTemplate` (из стора в момент вызова).
  const resolvedTemplate = useMemo(
    () => getExternalPromptTemplate(selectedChatId, agentId),
    [getExternalPromptTemplate, selectedChatId, agentId]
  );
  // Кастомным считаем любой шаблон, отличный от встроенного default — включая
  // переопределение под агента, а не только per-chat.
  const hasCustomTemplate = resolvedTemplate.trim() !== DEFAULT_EXTERNAL_PROMPT_TEMPLATE.trim();
  const prompt = useMemo(
    () =>
      buildExternalPrompt(systemPrompt, userPrompt, {
        template: resolvedTemplate,
        agentName,
        chatName: selectedChat.name,
      }),
    [systemPrompt, userPrompt, agentName, selectedChat.name, resolvedTemplate]
  );
  const tokens = useMemo(() => estimateTokensForExternal(prompt), [prompt]);

  /**
   * Источник системного промпта: override книги перекрывает дефолт агента.
   * От него зависит бейдж секции и кнопка перехода в аудите.
   */
  const systemSource: PromptSystemSource = useMemo(() => {
    const override = book?.pipeline?.stages.find(stage => stage.agentId === agentId)
      ?.systemPromptOverride;
    if (override) return 'override';
    if (agentConfig && agentConfig.builtIn === false) return 'custom-agent';
    return 'agent-default';
  }, [book, agentId, agentConfig]);

  // Аудит: объём, подписи интерфейса и дубли служебных блоков. Только предупреждения.
  const auditIssues = useMemo(
    () => auditPrompts({ system: systemPrompt, user: userPrompt, book, systemSource }),
    [systemPrompt, userPrompt, book, systemSource]
  );
  const userBlocks = useMemo(() => detectPromptBlocks(userPrompt), [userPrompt]);

  // Предупреждение о лимите ответа выбранного чата: оно про длину ответа,
  // поэтому живёт в шаге «Вставьте ответ», а не в справочнике.
  const expectedTokens = wordRange ? estimateWordsToTokens(wordRange.max) : 0;
  const limitWarning =
    wordRange && selectedChat.outputTokenLimit && expectedTokens > selectedChat.outputTokenLimit
      ? `Чат ${selectedChat.name} отдаёт ≈${selectedChat.outputTokenLimit} токенов — глава может обрезаться. Уменьшите объём или выберите чат с большим лимитом`
      : null;

  const { parsed, parseError } = useMemo(() => {
    const value = response.trim();
    if (!value) return { parsed: null, parseError: null as string | null };
    try {
      return { parsed: parseExternalResponse(response, responseFormat), parseError: null };
    } catch (error) {
      return { parsed: null, parseError: getErrorMessage(error) || 'Не удалось разобрать ответ' };
    }
  }, [response, responseFormat]);

  /** Единственный источник правды для активности обеих CTAs. */
  const canApply = Boolean(parsed) && !parseError && !qwenRequestId;
  const qwenSelected = Boolean(desktopChat?.qwen) && selectedChat.id === 'qwen';
  const canAutoQwen = qwenSelected && chatOpenMode === 'internal';
  const qwenNeedsInternal = qwenSelected && chatOpenMode === 'external';

  const handleChatChange = (id: string) => {
    if (qwenRequestId && desktopChat?.qwen) {
      desktopChat.qwen.cancel(qwenRequestId);
      qwenRequestRef.current = null;
      setQwenRequestId(null);
      setQwenNotice(null);
    }
    setSelectedChatId(id);
    setString(STORAGE_KEYS.externalFavoriteChat, id);
  };

  const handleQwenRun = () => {
    const qwen = desktopChat?.qwen;
    if (!qwen) return;
    if (chatOpenMode !== 'internal') {
      showError('Ответ через Qwen работает только в панели приложения. Переключите режим в настройках.');
      return;
    }
    if (qwenRequestId) {
      qwen.cancel(qwenRequestId);
      qwenRequestRef.current = null;
      setQwenRequestId(null);
      setQwenNotice('Запрос к Qwen отменён.');
      return;
    }

    setQwenNotice('Qwen печатает ответ… Можно остановить.');
    setResponse('');
    if (responseDraftRef) responseDraftRef.current = '';
    const requestId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    qwenRequestRef.current = requestId;
    setQwenRequestId(requestId);

    void (async () => {
      const opened = await useEmbeddedChatStore.getState().open('qwen', prompt);
      if (!opened) {
        qwenRequestRef.current = null;
        setQwenRequestId(null);
        return;
      }
      const result = await qwen.run(prompt, requestId);
      if (!result.ok) {
        if (qwenRequestRef.current === requestId) {
          qwenRequestRef.current = null;
          setQwenRequestId(null);
        }
        const message = result.reason || 'Не удалось запустить Qwen.';
        setQwenNotice(message);
        showError(message);
      }
    })().catch(error => {
      if (qwenRequestRef.current === requestId) {
        qwenRequestRef.current = null;
        setQwenRequestId(null);
      }
      const message = getErrorMessage(error) || 'Не удалось запустить Qwen.';
      setQwenNotice(message);
      showError(message);
    });
  };

  const handleApply = (continuePipeline: boolean) => {
    if (!canApply || !parsed) return;
    try {
      onApply(parsed, { continuePipeline, prompt });
    } catch (error) {
      showError(getErrorMessage(error) || 'Не удалось применить ответ внешнего чата');
    }
  };

  const footer = (
    <div className="w-full space-y-2">
      {parseError ? (
        <p className="flex items-start gap-1.5 text-2xs leading-snug text-danger">
          <AlertCircle className="mt-0.5 w-3.5 h-3.5 shrink-0" />
          <span>
            Ответ не разобран ({responseFormat.toUpperCase()}): {parseError}
          </span>
        </p>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-2 [&>button]:shrink-0">
        {extraActions}
        <Button type="button" variant="ghost" className="rounded-xl text-muted-foreground" onClick={onClose}>
          Отмена
        </Button>
        <Button
          type="button"
          variant="outline"
          className="rounded-xl gap-1.5"
          disabled={!canApply}
          onClick={() => handleApply(false)}
        >
          <ClipboardCheck className="w-4 h-4" /> {applyLabel ?? 'Применить'}
        </Button>
        {continueLabel !== null && (
          <Button
            type="button"
            className="rounded-xl gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
            disabled={!canApply}
            onClick={() => handleApply(true)}
            title="Применить результат и запустить следующий этап пайплайна"
          >
            {continueLabel ?? 'Применить и продолжить пайплайн'}
            <ArrowRight className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={next => {
        if (!next) onClose();
      }}
      testId={testId}
      size="2xl"
      keepChatDock={keepChatDock}
      dockAware={dockAware}
      icon={<MessagesSquare className="h-5 w-5" />}
      title={`Внешний чат: ${agentName}`}
      headerActions={
        <>
          <ExternalChatSelect
            value={selectedChatId}
            onValueChange={handleChatChange}
            agentId={agentId}
            title={`Чаты для «${agentName}»`}
            className="h-8 w-[190px] text-xs"
          />

          {isChatLink(selectedChat) ? (
            desktopChat ? (
              <div className="flex">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 rounded-l-xl rounded-r-none text-xs"
                  data-testid="external-prompt-open"
                  title={
                    chatOpenMode === 'internal'
                      ? 'Откроется в панели приложения — сессия чата сохранится'
                      : 'Откроется в системном браузере'
                  }
                  onClick={() => {
                    void openExternalChat(selectedChat.id, { prompt });
                  }}
                >
                  Открыть
                  {chatOpenMode === 'internal' ? (
                    <AppWindow className="w-3.5 h-3.5" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-l-none rounded-r-xl border-l-0 px-2"
                      aria-label="Другой способ открытия чата"
                      title="Другой способ открытия"
                    >
                      <COLLAPSE className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => {
                        void openExternalChat(selectedChat.id, {
                          prompt,
                          forceMode: 'internal',
                        });
                      }}
                    >
                      В панели приложения
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        void openExternalChat(selectedChat.id, {
                          prompt,
                          forceMode: 'external',
                        });
                      }}
                    >
                      В системном браузере
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : (
              <Button variant="outline" size="sm" asChild className="gap-1.5 rounded-xl text-xs">
                <a
                  href={selectedChat.url}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="external-prompt-open"
                >
                  Открыть
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </Button>
            )
          ) : (
            <Button variant="outline" size="sm" disabled className="gap-1.5 rounded-xl text-xs">
              Открыть
              <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          )}
        </>
      }
      footer={footer}
    >
      <div className="space-y-5">
        {noticeNode}

        {/* Причина автоперехода: этап деградировал во внешний чат не по желанию
            автора (например, нет ключа API). Инлайн вместо тоста. */}
        {notice && (
          <div
            data-testid="external-prompt-notice"
            className="flex items-start gap-2 rounded-2xl border border-info/25 bg-info/10 p-2.5 text-2xs leading-snug text-info dark:border-info/30 dark:bg-info/15 dark:text-info"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Замечания видит только ревизия: остальным этапам «паспорт правок» не нужен. */}
        {agentId === 'reviser' && (
          <ExternalCritiqueNotes count={critiqueCount} sources={critiqueSources} />
        )}

        {/* Что именно уйдёт в сторонний сервис: не только задание, но и текст
            главы/канон. Ключ API не копируется, но объём передачи автор должен
            видеть до нажатия «Скопировать». */}
        <p
          data-testid="external-prompt-privacy"
          className="rounded-xl border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-2xs leading-snug text-muted-foreground dark:border-zinc-800 dark:bg-zinc-900/50"
        >
          В промпт входят системная инструкция, задание и контекст книги (у писателя и
          планировщика — канон и текст главы). Он уйдёт в выбранный внешний чат; ключ API не
          копируется.
        </p>

        {/* Шаг 1. Промпт */}
        <section className="space-y-2">
          <StepHeader
            step={1}
            icon={<Copy className="w-3.5 h-3.5 text-primary" />}
            title="Скопируйте промпт"
            extra={
              wordRange ? (
                <Badge variant="secondary" className="rounded-lg text-2xs">
                  {wordRange.min}–{wordRange.max} слов
                </Badge>
              ) : null
            }
          />

          {/* Сегмент «Целиком / По частям»: тот же промпт, но с разбором по секциям. */}
          <SegmentedControl
            value={promptView}
            onChange={setPromptView}
            ariaLabel="Вид промпта"
            size="sm"
            semantics="tabs"
            className="w-fit"
            options={[
              { id: 'full', label: 'Целиком' },
              { id: 'sections', label: 'По частям' },
            ]}
          />

          {promptView === 'full' ? (
            <ChatPromptBlock
              prompt={prompt}
              label={`Для чата «${selectedChat.name}»`}
              tokens={tokens}
              testId="external-prompt-block"
              promptTestId="external-prompt-text"
              copyTestId="external-prompt-copy"
            />
          ) : (
            <ExternalPromptSections
              systemPrompt={systemPrompt}
              userPrompt={userPrompt}
              userBlocks={userBlocks}
              systemSource={systemSource}
            />
          )}

          <PromptAuditBanner issues={auditIssues} systemSource={systemSource} />
        </section>

        {/* Шаг 2. Ответ — сразу под промптом, без списка чатов между шагами. */}
        <section className="space-y-2 border-t border-zinc-100 pt-4 dark:border-zinc-800">
          <StepHeader
            step={2}
            icon={<ClipboardCheck className="w-3.5 h-3.5 text-primary" />}
            title="Вставьте ответ из чата"
            extra={
              <span className="font-mono text-2xs text-muted-foreground">{response.length} симв.</span>
            }
          />

          {qwenNeedsInternal && (
            <div className="flex items-start gap-2 rounded-2xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Ответ через Qwen работает только в панели приложения. Переключите
                режим в «Настройки → Интерфейс → Внешние чаты» или отправьте промпт
                вручную.
              </span>
            </div>
          )}

          {canAutoQwen && (
            <div className="space-y-2 rounded-2xl border border-primary/20 bg-primary/5 p-2.5 dark:border-primary/25 dark:bg-primary/10">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 rounded-xl text-xs"
                  data-testid="external-qwen-run"
                  onClick={handleQwenRun}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {qwenRequestId ? 'Остановить Qwen' : 'Ответ через Qwen'}
                </Button>
              </div>
              <p className="text-2xs leading-snug text-muted-foreground">
                Работает только в панели приложения; нужен вход в Qwen. Ответ заменит
                поле ниже — проверьте его перед применением.
              </p>
              {qwenNotice && (
                <p className="text-2xs leading-snug text-primary" data-testid="external-qwen-notice">
                  {qwenNotice}
                </p>
              )}
            </div>
          )}

          {limitWarning && (
            <div className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              <span>{limitWarning}</span>
            </div>
          )}

          <Textarea
            value={response}
            onChange={e => {
              setResponse(e.target.value);
              if (responseDraftRef) responseDraftRef.current = e.target.value;
            }}
            rows={6}
            disabled={Boolean(qwenRequestId)}
            placeholder={qwenRequestId ? 'Qwen печатает ответ…' : 'Вставьте сюда ответ из чата…'}
            // Поле — у кромки тела модалки: внутренний ring вместо срезанного.
            className={cn('resize-y rounded-2xl text-2xs leading-relaxed', focusRingInsetClass)}
          />
        </section>

        {/* Предпросмотр разобранного ответа: свой компонент — диалог держит воронку */}
        {response.trim() && (
          <ExternalResponsePreview
            parsed={parsed}
            parseError={parseError}
            responseFormat={responseFormat}
            agentId={agentId}
          />
        )}

        {/* Справочник чатов: помогает выбрать сервис, но шагом не является. */}
        <ExternalChatReference
          agentId={agentId}
          agentName={agentName}
          selectedChatId={selectedChatId}
          onSelect={handleChatChange}
          chatNote={selectedChat.note}
          hasCustomTemplate={hasCustomTemplate}
          onConfigureTemplate={() => {
            // Deep-link в «Промпт-мастерскую»: «Обёртка этапа» с целью «чат: текущий».
            onClose();
            emitAppCommand({
              type: 'open-agent-tab',
              tab: 'external',
              workshop: { tab: 'wrapper', target: { kind: 'chat', chatId: selectedChatId } },
            });
          }}
        />
      </div>
    </ModalShell>
  );
};
