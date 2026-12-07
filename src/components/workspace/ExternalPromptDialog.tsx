import React, { useMemo, useState } from 'react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Textarea } from '../ui/textarea';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Info,
  MessagesSquare,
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

  const book = useBookStore(state => state.currentBook);
  const agentConfig = useAgentConfig(agentId, book);

  const selectedChat = getExternalChat(selectedChatId);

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
  const canApply = Boolean(parsed) && !parseError;

  const handleChatChange = (id: string) => {
    setSelectedChatId(id);
    setString(STORAGE_KEYS.externalFavoriteChat, id);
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
            <Button variant="outline" size="sm" asChild className="gap-1.5 rounded-xl text-xs">
              <a href={selectedChat.url} target="_blank" rel="noreferrer">
                Открыть
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </Button>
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
            placeholder="Вставьте сюда ответ из чата…"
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
