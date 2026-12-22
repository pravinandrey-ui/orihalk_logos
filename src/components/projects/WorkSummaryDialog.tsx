import React, { useEffect, useMemo, useState } from 'react';
import { Book } from '../../types/book';
import { WorkSummary, toBookSummaries } from '../../types/summary';
import {
  arcTitle,
  buildWorkSummaryDraft,
  buildWorkSummaryHeader,
  formatWorkSummary,
  hasChapterSummaries,
  resolveStoredSummary,
  tailTitle,
} from '../../utils/bookSummary';
import { readBookById } from '../../utils/storage';
import { resolveFinaleConfig, runDeterministicFinaleAudit } from '../../utils/finaleControl';
import { buildWorkSummaryExternalPrompt, runWorkSummarizer } from '../../agents/runner';
import { WorkSummaryResultSchema } from '../../agents/schemas';
import { hasActiveApiKey } from '../../utils/pipelineResolve';
import { getSessionChannel } from '../../utils/launchChannel';
import { showError, showSuccess } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import { toUserMessage } from '../../utils/appError';
import { reportError } from '../../utils/errorReporter';
import { isModelDebugOn, probeModelLabel, queueProbe } from '../../utils/modelDebug';
import { emitAppCommand } from '../../utils/commandBus';
import type { DebugProbe } from '../../types/debugProbe';
import { estimateTokens } from '../../utils/llmClient';
import { buildExternalPrompt, parseExternalResponse } from '../../utils/externalPrompt';
import { getString, setString } from '../../utils/localStore';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { DEFAULT_EXTERNAL_CHAT_ID, getExternalChat } from '../../data/externalChats';
import { useBookStore } from '../../stores/useBookStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { resolveExternalPromptTemplate, useSettingsStore } from '../../stores/useSettingsStore';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { ExternalChatSelect } from '../external/ExternalChatSelect';
import { ModalShell } from '../ui/modal-shell';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { Textarea } from '../ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { cn } from '@/lib/utils';
// icon-allow-file: «готово» (`SUCCESS`) и «ИИ-полировка» (`AI_GENERATE`)
// повторяются в трёх местах диалога, но это один и тот же смысл — плашка
// готовности, разбор ответа и действие говорят об одном и том же состоянии.
import {
  AI_GENERATE,
  BUSY,
  CHAPTER_META,
  CONFIRM,
  DEBUG,
  ERROR,
  EXTERNAL,
  PIPELINE,
  REFRESH,
  SUCCESS,
  UNDO,
  WARNING,
} from '../icons/semantics';

interface WorkSummaryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Книга, для которой открыт диалог: полный документ читается по id. */
  bookId: string | null;
  /** Открыть диалог продолжения цикла, передав актуальный текст саммари. */
  onRequestContinuation: (book: Book, summaryText: string) => void;
}

/** Полный документ книги: открытая берётся из «живого» стора, закрытая — из хранилища. */
async function loadBook(bookId: string | null): Promise<Book | null> {
  if (!bookId) return null;
  const live = useBookStore.getState().currentBook;
  if (live?.id === bookId) return live;
  return readBookById(bookId);
}

/**
 * Диалог «Саммари произведения»: шапка стиля и статистики, арки глав, заметки о
 * стилистике и действия — пересборка, ИИ-полировка, копирование, отметка
 * завершённости и запуск продолжения цикла. Доступен только из менеджера
 * проектов (на карточке произведения).
 */
export const WorkSummaryDialog: React.FC<WorkSummaryDialogProps> = ({
  open,
  onOpenChange,
  bookId,
  onRequestContinuation,
}) => {
  const summaryLlm = useSettingsStore(state => state.summaryLlm);
  const { showAi } = useInterfaceMode();

  const [book, setBook] = useState<Book | null>(null);
  const [summary, setSummary] = useState<WorkSummary | null>(null);
  const [isImproving, setIsImproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * Книга читается асинхронно: пока чтение идёт, «Книга не найдена» — ложное
   * состояние (документ есть, его просто ещё не прочитали).
   */
  const [loading, setLoading] = useState(false);
  /** ИИ-результат ушёл в пробы: баннер честно говорит, что книга не изменилась. */
  const [probeQueued, setProbeQueued] = useState(false);

  // Канал ИИ-полировки: API или бесплатный внешний чат (промпт копируется,
  // ответ вставляется обратно). Внешний чат не тратит токены и доступен всегда.
  const [channel, setChannel] = useState<'api' | 'external'>('api');
  const [chatId, setChatId] = useState(
    () => getString(STORAGE_KEYS.externalFavoriteChat) || DEFAULT_EXTERNAL_CHAT_ID
  );
  const [externalResponse, setExternalResponse] = useState('');
  const [externalOpenedAt, setExternalOpenedAt] = useState(() => Date.now());
  const [promptExpanded, setPromptExpanded] = useState(false);

  // Загрузка под открытие: документ книги + сохранённая ИИ-надстройка (если есть).
  // Чтение асинхронное (слой хранения), поэтому устаревший ответ отсекаем флагом.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    void loadBook(bookId)
      .then(loaded => {
        if (cancelled) return;
        setBook(loaded);
        setSummary(loaded ? resolveStoredSummary(loaded) : null);
        setError(null);
        setIsImproving(false);
        setProbeQueued(false);
        setExternalResponse('');
        setExternalOpenedAt(Date.now());
        // Дефолтный канал от шва: сессия рабочей зоны сильнее провенанса книги,
        // «Пайплайн» — это провенанс («как настроено»). Дальше поправки, которые
        // не дают предложить заведомо неработающий путь: нет ключа или выключена
        // ИИ-полировка — предлагаем бесплатный чат, а не выключенную кнопку.
        const session = getSessionChannel();
        const wantsApi =
          session !== 'pipeline'
            ? session === 'api'
            : loaded?.generationConfig?.channel !== 'external';
        const preferExternal =
          !wantsApi || !hasActiveApiKey() || !useSettingsStore.getState().summaryLlm;
        setChannel(preferExternal ? 'external' : 'api');
      })
      .catch(caught => {
        // Раньше отказ чтения уходил в `unhandledrejection`: диалог просто
        // оставался пустым без объяснения.
        if (cancelled) return;
        setError(toUserMessage(caught, 'Не удалось прочитать книгу для сводки'));
        reportError(caught, 'projects.work-summary', { silent: true });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, bookId]);

  // Шапка всегда собирается по свежим данным книги — статистика и статус не устаревают.
  const header = useMemo(() => (book ? buildWorkSummaryHeader(book) : null), [book]);
  const displaySummary = useMemo<WorkSummary | null>(
    () => (summary && header ? { ...summary, header } : summary),
    [summary, header]
  );

  const readiness = useMemo(() => {
    if (!book) return null;
    const cfg = resolveFinaleConfig(book);
    const audit = runDeterministicFinaleAudit(book, cfg.mode, cfg.maxOpenThreads);
    return {
      confirmed: audit.passed || (cfg.mode === 'closed' && audit.openThreads.length === 0),
      openThreads: audit.openThreads.length,
    };
  }, [book]);

  const hasSummaries = hasChapterSummaries(book);
  // Внешний чат не тратит API, поэтому недоступен только при выключенной
  // настройке ИИ-полировки или когда в книге нет саммари глав.
  const apiAllowed = hasActiveApiKey() && summaryLlm;
  const aiAllowed = summaryLlm && (channel === 'external' || apiAllowed);
  const completed = Boolean(book?.completedAt);

  /** Запись саммари в книгу (вне контекста книги — кэш контекста не трогаем). */
  const persist = (next: WorkSummary, target: Book) => {
    const stored = toBookSummaries(next);
    useBookStore.getState().saveBookSummaries(target.id, stored);
    setBook(prev => (prev ? { ...prev, summaries: stored } : prev));
  };

  /** Детерминированная пересборка: ИИ-надстройка сбрасывается до нового запуска. */
  const handleRefresh = () => {
    if (!book) return;
    const next = buildWorkSummaryDraft(book);
    setSummary(next);
    setError(null);
    setProbeQueued(false);
    persist(next, book);
    showSuccess('Сводка пересобрана из саммари глав');
  };

  /**
   * Сборка пробы отладки из готового ответа саммаризатора: ничего не вызывает,
   * сеть уже отработала. `apply` пишет ровно то, что записал бы обычный путь.
   */
  const buildSummaryProbe = (
    draft: WorkSummary,
    result: { body: string; styleNotes?: string; ai: boolean },
    target: Book
  ): Omit<DebugProbe, 'id' | 'at'> => {
    const next: WorkSummary = {
      ...draft,
      body: result.body,
      ...(result.styleNotes ? { styleNotes: result.styleNotes } : {}),
      ai: result.ai,
      updatedAt: Date.now(),
    };
    return {
      agentId: 'workSummarizer',
      agentName: 'Саммари произведения',
      bookId: target.id,
      target: 'Саммари произведения',
      targetKey: 'work-summary',
      model: probeModelLabel('workSummarizer'),
      fields: [
        { label: 'Тело сводки', before: draft.body?.trim() || '—', after: next.body?.trim() || '—' },
        {
          label: 'Заметки о стилистике',
          before: draft.styleNotes?.trim() || '—',
          after: next.styleNotes?.trim() || '—',
        },
      ],
      apply: () => {
        persist(next, target);
        setSummary(next);
        setProbeQueued(false);
      },
      rerun: async route => {
        const repeated = await runWorkSummarizer(target, draft, () => {}, route);
        return buildSummaryProbe(draft, repeated, target);
      },
    };
  };

  const handleImprove = async () => {
    if (!book || !displaySummary) return;
    setIsImproving(true);
    setError(null);
    try {
      const result = await runWorkSummarizer(book, displaySummary, () => {});
      // Режим отладки: книга не меняется, результат ждёт решения в пробе.
      if (isModelDebugOn('workSummarizer')) {
        queueProbe(buildSummaryProbe(displaySummary, result, book));
        setProbeQueued(true);
        return;
      }
      const next: WorkSummary = {
        ...displaySummary,
        body: result.body,
        ...(result.styleNotes ? { styleNotes: result.styleNotes } : {}),
        ai: result.ai,
        updatedAt: Date.now(),
      };
      setSummary(next);
      persist(next, book);
      if (result.ai) showSuccess('Саммари улучшено ИИ и сохранено в книгу');
      else showError('ИИ-полировка недоступна — показана детерминированная сводка');
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setIsImproving(false);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Внешний чат: тот же промпт, что уходит в API                       */
  /* ---------------------------------------------------------------- */

  const templates = useSettingsStore(state => state.externalPromptTemplate);
  const selectedChat = getExternalChat(chatId);

  // Промпт собирается под выбранный чат: шаблон обёртки тот же, что у этапов
  // пайплайна (per-chat → глобальный → default), содержимое — промпт API-пути.
  const externalPrompt = useMemo(() => {
    if (!book || !displaySummary) return null;
    const stagePrompt = buildWorkSummaryExternalPrompt(book, displaySummary);
    const template = resolveExternalPromptTemplate(templates, chatId, 'workSummarizer');
    return {
      ...stagePrompt,
      prompt: buildExternalPrompt(stagePrompt.systemPrompt, stagePrompt.userPrompt, {
        template,
        agentName: stagePrompt.agentName,
        chatName: selectedChat.name,
      }),
    };
    // `templates` в зависимостях: правка шаблонов в мастерской пересобирает промпт.
  }, [book, displaySummary, chatId, selectedChat.name, templates]);

  // Разбор ответа чата показываем до применения: ошибка формата видна сразу.
  const externalParse = useMemo(() => {
    const raw = externalResponse.trim();
    if (!raw) return { ok: false, message: null as string | null, body: '', styleNotes: '' };
    try {
      const parsed = parseExternalResponse(raw, 'json');
      const result = WorkSummaryResultSchema.parse(parsed.json);
      const body = (result.body || '').trim();
      if (!body) return { ok: false, message: 'В ответе нет текста саммари (поле body)', body: '', styleNotes: '' };
      return { ok: true, message: null, body, styleNotes: (result.styleNotes || '').trim() };
    } catch (caught) {
      return { ok: false, message: getErrorMessage(caught) || 'Не удалось разобрать JSON', body: '', styleNotes: '' };
    }
  }, [externalResponse]);

  /** Применяет ответ внешнего чата тем же путём, что и API-полировка. */
  const handleApplyExternal = () => {
    if (!book || !displaySummary || !externalParse.ok || !externalPrompt) return;
    const next: WorkSummary = {
      ...displaySummary,
      body: externalParse.body,
      ...(externalParse.styleNotes ? { styleNotes: externalParse.styleNotes } : {}),
      ai: true,
      updatedAt: Date.now(),
    };
    setSummary(next);
    persist(next, book);
    setError(null);

    // Журнал: внешний вызов не тратит API, поэтому пишем готовую запись.
    const { provider, config } = useSettingsStore.getState().getActiveConfig();
    useApiStatsStore.getState().recordExternalCall({
      agentName: externalPrompt.agentName,
      agentId: externalPrompt.agentId,
      provider,
      model: config.model,
      promptTokens: estimateTokens(externalPrompt.prompt),
      completionTokens: estimateTokens(externalResponse),
      durationMs: Math.max(1, Date.now() - externalOpenedAt),
      bookId: book.id,
    });

    setExternalResponse('');
    showSuccess('Саммари из внешнего чата применено и сохранено');
  };

  const handleToggleCompleted = () => {
    if (!book) return;
    const store = useBookStore.getState();
    if (completed) {
      store.clearBookCompleted(book.id);
      setBook(prev => (prev ? { ...prev, completedAt: undefined } : prev));
      showSuccess('Отметка завершённости снята');
      return;
    }
    const at = Date.now();
    store.markBookCompleted(book.id);
    setBook(prev => (prev ? { ...prev, completedAt: at } : prev));
    showSuccess('Книга отмечена завершённой — доступно продолжение цикла');
  };

  // Отметка завершённости — решение автора, а не награда за идеальный аудит:
  // готовность (`readiness.confirmed`) остаётся подсказкой, а не гейтом.
  const showMarkCompleted = !completed;
  const showClearCompleted = completed;

  const footer = (
    <>
      <Button
        variant="outline"
        onClick={handleRefresh}
        disabled={!book || isImproving}
        className="gap-1.5 rounded-xl text-xs"
      >
        <REFRESH className="h-3.5 w-3.5" />
        Обновить
      </Button>

      {showAi && (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <Button
              variant="outline"
              onClick={() =>
                channel === 'external' ? handleApplyExternal() : void handleImprove()
              }
              disabled={
                !book ||
                !aiAllowed ||
                isImproving ||
                !hasSummaries ||
                (channel === 'external' && !externalParse.ok)
              }
              data-testid="work-summary-ai-apply"
              className="w-full gap-1.5 rounded-xl text-xs sm:w-auto"
            >
              {isImproving ? (
                <BUSY className="h-3.5 w-3.5 animate-spin" />
              ) : channel === 'external' ? (
                <CONFIRM className="h-3.5 w-3.5 text-primary" />
              ) : (
                <AI_GENERATE className="h-3.5 w-3.5 text-primary" />
              )}
              {channel === 'external' ? 'Применить ответ' : 'Улучшить ИИ'}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[240px] text-xs">
          {!summaryLlm
            ? 'ИИ-полировка выключена настройкой «ИИ-полировка саммари произведения».'
            : !hasSummaries
            ? 'Сначала нужны саммари глав — сводка собирается из них.'
            : channel === 'external'
            ? externalParse.ok
              ? 'Применить ответ из внешнего чата: тело сводки и заметки о стилистике.'
              : 'Вставьте JSON-ответ внешнего чата в поле ниже.'
            : !apiAllowed
            ? 'Нужен ключ API активного провайдера — или выберите внешний чат.'
            : 'Сжать сводку в связный пересказ и добавить заметки о стилистике.'}
        </TooltipContent>
      </Tooltip>
      )}

      <CopyButton
        text={displaySummary ? formatWorkSummary(displaySummary) : ''}
        disabled={!displaySummary || !hasSummaries}
        label="Скопировать всё"
      />

      <CopyButton
        text={displaySummary?.body || ''}
        disabled={!displaySummary || !hasSummaries}
        label="Скопировать текст"
      />

      {showMarkCompleted && (
        <Button
          variant="outline"
          onClick={handleToggleCompleted}
          className="gap-1.5 rounded-xl border-success/25 text-xs text-success hover:bg-success/90 hover:text-success-foreground dark:hover:text-success-foreground dark:border-success/30 dark:text-success dark:hover:bg-success/90 dark:hover:text-success-foreground"
        >
          <SUCCESS className="h-3.5 w-3.5" />
          Отметить книгу завершённой
        </Button>
      )}
      {showClearCompleted && (
        <Button
          variant="outline"
          onClick={handleToggleCompleted}
          className="gap-1.5 rounded-xl border-success/25 text-xs text-success hover:bg-success/90 hover:text-success-foreground dark:hover:text-success-foreground dark:border-success/30 dark:text-success dark:hover:bg-success/90 dark:hover:text-success-foreground"
        >
          <UNDO className="h-3.5 w-3.5" />
          Снять отметку завершённости
        </Button>
      )}

      {/* Выход у диалога один — крестик шапки (и `Esc`). Кнопка «Закрыть» в
          подвале была третьим элементом рядом с «Скопировать» и «Улучшить ИИ» и
          читалась как ещё одно действие, а не как выход. */}

      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <Button
              onClick={() => book && displaySummary && onRequestContinuation(book, formatWorkSummary(displaySummary))}
              disabled={!book || !completed}
              className="w-full gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90 sm:w-auto"
            >
              <PIPELINE className="h-3.5 w-3.5" />
              Написать продолжение
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[240px] text-xs">
          {completed
            ? 'Создать книгу-продолжение: стиль сохранится, синопсис заполнится саммари.'
            : 'Доступно после завершения книги.'}
        </TooltipContent>
      </Tooltip>
    </>
  );

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<CHAPTER_META className="h-5 w-5" />}
      title="Саммари произведения"
      description="Итог книги: шапка стиля, арки глав и продолжение цикла"
      footer={footer}
    >
      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-danger/25 bg-danger/10 p-3 text-xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
          <ERROR className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {probeQueued && (
        <div
          data-testid="work-summary-probe-banner"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/25 bg-primary/10 p-3 text-xs text-zinc-800 dark:text-zinc-100"
        >
          <DEBUG className="h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            Саммари не записано — проба в очереди. Книга не изменилась.
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-7 rounded-lg px-2 text-2xs"
            onClick={() => emitAppCommand({ type: 'open-debug-probes' })}
          >
            Открыть пробы
          </Button>
        </div>
      )}

      {!book && (
        <p className="rounded-2xl bg-zinc-50 p-6 text-center text-xs text-muted-foreground dark:bg-zinc-800/40">
          {loading ? 'Загружаю книгу…' : 'Книга не найдена.'}
        </p>
      )}

      {book && displaySummary && (
        <div className="space-y-4">
          {/* Шапка саммари: название, жанры, аудитория, авторы, тон, образец, статистика */}
          <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/50">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-bold text-zinc-900 dark:text-zinc-100">
                  «{header?.title}»
                </h3>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {header?.genres.map(genre => (
                    <Badge
                      key={genre}
                      variant="outline"
                      className="rounded-lg border-zinc-300 text-2xs font-medium text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      {genre}
                    </Badge>
                  ))}
                  {header?.audience && (
                    <Badge
                      variant="outline"
                      className="rounded-lg border-info/25 text-2xs font-medium text-info dark:border-info/30 dark:text-info"
                    >
                      {header.audience}
                    </Badge>
                  )}
                  <Badge
                    variant="outline"
                    className={cn(
                      'rounded-lg text-2xs font-bold',
                      completed
                        ? 'border-success/25 text-success dark:border-success/30 dark:text-success'
                        : 'border-zinc-300 text-muted-foreground dark:border-zinc-700 dark:text-muted-foreground'
                    )}
                  >
                    {completed ? 'завершена' : 'черновик'}
                  </Badge>
                </div>
              </div>
              <div className="shrink-0 text-right text-2xs text-muted-foreground">
                <div
                  title="Готово — когда в главе есть текст и завершены все шаги её прогона"
                >
                  Глав: <strong className="text-zinc-700 dark:text-zinc-300">{header?.chapterCount ?? 0}</strong>{' '}
                  (написано {header?.writtenChapters ?? 0}, готово {header?.completedChapters ?? 0})
                </div>
                <div>
                  Слов:{' '}
                  <strong className="text-zinc-700 dark:text-zinc-300">{header?.totalWords ?? 0}</strong>
                </div>
                <div>Глав с саммари: {summarisedCount(book)}</div>
              </div>
            </div>

            {(header?.authors.length || header?.tone) && (
              <div className="mt-3 space-y-1 border-t border-zinc-200/70 pt-3 text-2xs text-zinc-600 dark:border-zinc-800 dark:text-muted-foreground">
                {header && header.authors.length > 0 && (
                  <div>Манера: {header.authors.map(author => `«${author.name}»`).join(', ')}</div>
                )}
                {header?.tone && <div>Тон: {header.tone}</div>}
              </div>
            )}

            {header?.styleSample && (
              <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="mb-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Образец стиля · {header.styleSample.author}
                </div>
                <p className="whitespace-pre-wrap text-2xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {header.styleSample.text}
                </p>
              </div>
            )}
          </div>

          {/* ИИ-полировка: канал API / внешний чат, промпт и разбор ответа.
              Без ИИ её нет вовсе — детерминированная сборка и копирование работают
              как есть, без напоминаний о выключенной полировке. */}
          {showAi && (
          <div
            data-testid="work-summary-ai"
            className="rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950/40"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                <AI_GENERATE className="h-3.5 w-3.5 text-primary" />
                ИИ-полировка
              </span>
              <div
                role="group"
                aria-label="Канал ИИ-полировки"
                className="inline-flex rounded-xl border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
              >
                <button
                  type="button"
                  onClick={() => setChannel('api')}
                  aria-pressed={channel === 'api'}
                  disabled={!apiAllowed}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-2xs font-semibold transition-colors disabled:opacity-40',
                    channel === 'api'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-muted-foreground hover:text-zinc-700 dark:text-muted-foreground dark:hover:text-zinc-200'
                  )}
                >
                  API
                </button>
                <button
                  type="button"
                  onClick={() => setChannel('external')}
                  aria-pressed={channel === 'external'}
                  disabled={!summaryLlm}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-2xs font-semibold transition-colors disabled:opacity-40',
                    channel === 'external'
                      ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-100'
                      : 'text-muted-foreground hover:text-zinc-700 dark:text-muted-foreground dark:hover:text-zinc-200'
                  )}
                >
                  Внешний чат
                </button>
              </div>
            </div>

            {!summaryLlm ? (
              <p className="mt-2 text-2xs leading-snug text-muted-foreground">
                ИИ-полировка выключена настройкой «ИИ-полировка саммари произведения» —
                сводка собирается детерминированно из саммари глав.
              </p>
            ) : channel === 'api' ? (
              <p className="mt-2 text-2xs leading-snug text-muted-foreground">
                Промпт уйдёт через API активного провайдера: связный пересказ произведения
                и заметки о стилистике.
              </p>
            ) : (
              <div className="mt-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  <ExternalChatSelect
                    value={chatId}
                    agentId="workSummarizer"
                    onValueChange={id => {
                      setChatId(id);
                      setString(STORAGE_KEYS.externalFavoriteChat, id);
                    }}
                    className="flex-1"
                  />
                  <CopyButton
                    text={externalPrompt?.prompt ?? ''}
                    onCopy={() => {
                      // Копирование промпта — ещё и отметка «работа с чатом началась»:
                      // отсюда считается длительность ручного этапа в журнале.
                      setExternalOpenedAt(Date.now());
                    }}
                    disabled={!externalPrompt}
                    testId="work-summary-copy-prompt"
                    label="Скопировать промпт"
                    className="shrink-0"
                  />
                </div>

                {externalPrompt && (
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60">
                    <button
                      type="button"
                      onClick={() => setPromptExpanded(prev => !prev)}
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-2xs font-medium text-muted-foreground transition-colors hover:text-zinc-700 dark:text-muted-foreground dark:hover:text-zinc-200"
                    >
                      <span className="truncate">
                        Промпт для {selectedChat.name} · ≈
                        {estimateTokens(externalPrompt.prompt)} токенов
                      </span>
                      <span className="shrink-0">{promptExpanded ? 'Свернуть' : 'Показать'}</span>
                    </button>
                    <pre
                      className={cn(
                        'whitespace-pre-wrap break-words px-2.5 pb-2 font-sans text-2xs leading-relaxed text-zinc-600 dark:text-zinc-300',
                        promptExpanded ? 'max-h-64 overflow-y-auto' : 'line-clamp-3'
                      )}
                    >
                      {externalPrompt.prompt}
                    </pre>
                  </div>
                )}

                <div className="space-y-1">
                  <label
                    htmlFor="work-summary-external-response"
                    className="flex items-center gap-1.5 text-2xs font-medium text-zinc-600 dark:text-zinc-300"
                  >
                    <EXTERNAL className="h-3 w-3 text-primary" />
                    Ответ чата (JSON с полями body и styleNotes)
                  </label>
                  <Textarea
                    id="work-summary-external-response"
                    data-testid="work-summary-external-response"
                    value={externalResponse}
                    onChange={e => setExternalResponse(e.target.value)}
                    rows={3}
                    placeholder={'{\n  "body": "…",\n  "styleNotes": "…"\n}'}
                    className="resize-y rounded-xl font-mono text-2xs"
                  />
                  {externalResponse.trim() && (
                    <p
                      className={cn(
                        'flex items-start gap-1.5 text-2xs leading-snug',
                        externalParse.ok ? 'text-success' : 'text-warning'
                      )}
                    >
                      {externalParse.ok ? (
                        <SUCCESS className="mt-0.5 h-3 w-3 shrink-0 text-success" />
                      ) : (
                        <WARNING className="mt-0.5 h-3 w-3 shrink-0 text-warning" />
                      )}
                      <span className="min-w-0">
                        {externalParse.ok
                          ? 'Ответ разобран — примените кнопкой «Применить ответ».'
                          : externalParse.message}
                      </span>
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
          )}

          {/* Тело саммари: арки + не свёрнутые главы (или ИИ-версия тела) */}
          <div className="space-y-2.5" data-testid="work-summary-body">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Тело саммари
              </span>
              {showAi && displaySummary.ai && (
                <Badge
                  variant="outline"
                  className="gap-1 rounded-lg border-primary/25 text-2xs font-bold text-primary dark:border-primary/30 dark:text-primary"
                >
                  <AI_GENERATE className="h-2.5 w-2.5" />
                  полировано ИИ
                </Badge>
              )}
            </div>

            {!hasSummaries ? (
              <div className="flex items-start gap-2 rounded-2xl border border-warning/25 bg-warning/10 p-3.5 text-xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
                <WARNING className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <span>
                  Ни одна глава ещё не написана. Саммари собирается из итогов глав — напишите текст
                  глав, и они появятся здесь автоматически.
                </span>
              </div>
            ) : displaySummary.ai ? (
              <div className="rounded-2xl border border-primary/25 bg-white p-4 dark:border-primary/30 dark:bg-zinc-950/40">
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-700 dark:text-zinc-200">
                  {displaySummary.body}
                </p>
              </div>
            ) : (
              <>
                {displaySummary.arcs.map((arc, index) => (
                  <div
                    key={`${arc.fromChapter}-${arc.toChapter}`}
                    data-testid="work-summary-arc"
                    className="rounded-2xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-950/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                        {arcTitle(arc, index)}
                      </span>
                      <Badge
                        variant="outline"
                        className="shrink-0 rounded-lg border-zinc-300 text-2xs font-bold text-muted-foreground dark:border-zinc-700 dark:text-muted-foreground"
                      >
                        {arc.chapterCount} · {arc.wordCount} сл.
                      </Badge>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                      {arc.text}
                    </p>
                  </div>
                ))}

                {displaySummary.tail.length > 0 && (
                  <div
                    data-testid="work-summary-tail"
                    className="rounded-2xl bg-zinc-50 p-3.5 dark:bg-zinc-900/40"
                  >
                    <div className="mb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Не свёрнутые главы · {tailTitle(displaySummary.tail)}
                    </div>
                    <div className="space-y-1.5">
                      {displaySummary.tail.map(block => (
                        <p key={block.number} className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                          <span className="font-semibold text-zinc-700 dark:text-zinc-200">
                            Глава {block.number}.
                          </span>{' '}
                          {block.text}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                {displaySummary.arcs.length === 0 && (
                <p className="rounded-2xl bg-zinc-50 p-3 text-center text-2xs text-muted-foreground dark:bg-zinc-800/40">
                    Арки ещё не сложились: для свёртки нужно набрать объём примерно одной главы.
                  </p>
                )}
              </>
            )}
          </div>

          {/* Заметки о стилистике — аддитивное ИИ-дополнение */}
          {showAi && displaySummary.styleNotes && (
            <div className="rounded-2xl border border-primary/25 bg-primary/10 p-3.5 dark:border-primary/30 dark:bg-primary/15">
              <div className="mb-1 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-primary dark:text-primary">
                <AI_GENERATE className="h-3.5 w-3.5" />
                Заметки о стилистике
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-700 dark:text-zinc-200">
                {displaySummary.styleNotes}
              </p>
            </div>
          )}

          {/* Плашка готовности к продолжению */}
          <div
            className={cn(
              'rounded-2xl border p-3.5 text-2xs leading-snug',
              completed
                ? 'border-success/25 bg-success/10 text-success dark:border-success/30 dark:bg-success/15 dark:text-success'
                : 'border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-muted-foreground'
            )}
          >
            {completed ? (
              <span className="flex items-start gap-2">
                <SUCCESS className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>
                  Произведение завершено: саммари можно копировать, а из него — запустить продолжение
                  цикла с сохранением стиля.
                </span>
              </span>
            ) : readiness?.confirmed ? (
              <span>
                Финализация пройдена — отметьте книгу завершённой, чтобы открыть «Написать продолжение».
              </span>
            ) : (
              <span>
                Книга ещё не завершена: через финализацию остаётся{' '}
                {readiness?.openThreads ?? 0} открытых линий. Саммари можно собрать и скопировать уже
                сейчас.
              </span>
            )}
          </div>
        </div>
      )}
    </ModalShell>
  );
};

/** Число глав с саммари: показываем в шапке как источник сводки. */
function summarisedCount(book: Book): number {
  return (book.chapters || []).filter(ch => (ch.summary || '').trim().length > 0).length;
}
