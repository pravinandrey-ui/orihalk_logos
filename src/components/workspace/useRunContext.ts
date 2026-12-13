import { useCallback, useRef, useState } from 'react';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { useBookStore } from '../../stores/useBookStore';
import { useRunStore } from '../../stores/useRunStore';
import { Chapter } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';
import { hasStageRoute } from '../../agents/runner/stageRunner';
import { computeBibleFreshness, shouldAskBibleFreshness } from '../../hooks/useBibleFreshness';
import { actualizeBible } from '../../utils/bibleActualization';
import { launchWorldChannel } from '../../utils/launchChannel';
import { flushPendingContent } from '../../utils/pendingEdits';
import { resetContextSession } from '../../utils/contextSession';
import { describeEmptyAgentOutput } from '../../utils/agentMessages';
import { getErrorMessage } from '../../utils/errors';
import { showSuccess } from '../../utils/toast';
import { toast } from 'sonner';

/**
 * Контекст прогона: ключ провайдера, стрим, состояние «занято», ошибка агента и
 * pre-flight свежести Библии. Всё, что нужно любому обработчику агента, живёт
 * здесь — остальные хуки рабочей зоны получают этот набор готовым.
 */
export function useRunContext() {
  const getActiveConfig = useSettingsStore(state => state.getActiveConfig);
  const hasKeyForProvider = useSettingsStore(state => state.hasKeyForProvider);
  const appendStreamChunk = useApiStatsStore(state => state.appendStreamChunk);

  const primary = getActiveConfig();
  const hasKey = hasKeyForProvider(primary.provider);

  // Agent Execution state. Непрерывный прогон — тоже занятость: ручной агент не
  // должен стартовать поверх него, иначе `startRequest` оборвёт текущий запрос
  // прогона. `setIsBusy` остаётся только ручным флагом, `isBusy` — объединённым.
  const runActive = useRunStore(state => state.isRunning);
  // На паузе прогона запросов нет: ручной агент не может оборвать прогон и
  // должен быть доступен. Блокируем только живой запрос (или ручную работу).
  const runRequestActive = useApiStatsStore(state => state.activeRequest !== null);
  const [manualBusy, setManualBusy] = useState(false);
  const isBusy = manualBusy || (runActive && runRequestActive);
  const [busyAgentName, setBusyAgentName] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);

  // Pre-flight свежести Библии.
  const [freshnessChapters, setFreshnessChapters] = useState<Chapter[]>([]);
  const [isFreshnessOpen, setIsFreshnessOpen] = useState(false);
  const [isBibleUpdating, setIsBibleUpdating] = useState(false);
  /** Канал «Мира»: при `external` Библию обновляет ручной этап, а не API. */
  const [freshnessChannel, setFreshnessChannel] = useState<'api' | 'external'>('api');
  const freshnessResolver = useRef<((ok: boolean) => void) | null>(null);

  // Прокидываем токены живого стриминга в глобальный буфер для оверлея
  const streamHandler = (chunk: string) => appendStreamChunk(chunk);

  // Единая обработка сбоев агентов: причина видна в баннере рабочей зоны и
  // остаётся в журнале. Тост дублировал баннер и перекрывал плашку «Генерация
  // ИИ» — один сбой, одна поверхность.
  const reportAgentError = (e: unknown, fallback: string) => {
    const message: string = getErrorMessage(e);
    if (message.includes('прерван пользователем') || message.includes('отменен пользователем')) {
      return;
    }
    setAgentError(message || fallback);
  };

  const emptyOutputMessage = (agentLabel: string) =>
    describeEmptyAgentOutput({
      agentLabel,
      provider: primary.provider,
      model: primary.config.model,
    });

  const checkKeyBeforeRun = (stage?: PipelineStage): boolean => {
    // У этапа может быть своя модель с ключом: глобальный активный провайдер
    // тогда не обязателен. Проверка «только глобальный ключ» блокировала
    // рабочий маршрут этапа.
    const available = stage ? hasStageRoute(stage) : hasKey;
    if (!available) {
      setAgentError(
        stage
          ? `Для этапа «${stage.label}» не настроен доступ: выберите модель с ключом или задайте ключ активного провайдера ${primary.provider.toUpperCase()}.`
          : `Требуется API-ключ для провайдера ${primary.provider.toUpperCase()}.`
      );
      return false;
    }
    setAgentError(null);
    // Агент должен читать последнюю набранную фразу, а не версию до debounce.
    // Флаш раньше жил только в пути Writer.
    flushPendingContent();
    // Ручной запуск начинает новый тред переиспользования контекста.
    resetContextSession();
    return true;
  };

  /**
   * Перед генерацией и работой Writer: принудительно применяем отложенные
   * правки редактора и, если после обновления Библии появился новый текст,
   * показываем мягкое предупреждение. Возвращает false, если пользователь отменил.
   *
   * Модалка свежести не открывается, когда в пайплайне есть этап «Мир»
   * (`shouldAskBibleFreshness`): разрыв закроет Хранитель, а `resolve` при этом
   * не подвешивается — функция сразу возвращает `true`.
   */
  const ensureBibleFresh = useCallback(
    async (options?: { flush?: boolean }): Promise<boolean> => {
      // Флаш нужен перед генерацией (агент должен видеть свежий ввод), но не после
      // программной записи текста: локальное значение редактора в этот момент ещё
      // старое, и флаш вернул бы его обратно в главу.
      if (options?.flush !== false) flushPendingContent();
      const book = useBookStore.getState().currentBook;
      const result = computeBibleFreshness(book);
      if (import.meta.env.DEV) {
        console.debug('[useRunContext] проверка свежести Библии', {
          isStale: result.isStale,
          chapters: result.staleChapters.map(ch => ch.number),
        });
      }
      // Спрашиваем только когда есть что обновлять **и** в пайплайне нет «Мира»:
      // при «Мире» разрыв закроет Хранитель, модалка не нужна. Правило живёт в
      // предикате, поэтому pre-flight и проверка после записи не расходятся.
      if (!shouldAskBibleFreshness(book)) return true;
      // Канал берём у этапа «Мир», а не у канала прогона: предложение
      // «Обновить через API» при внешнем «Мире» сломало бы бесплатный пресет.
      // Сессия («Чат») при этом сильнее провенанса — решает шов.
      setFreshnessChannel(launchWorldChannel(book) === 'external' ? 'external' : 'api');
      return new Promise<boolean>(resolve => {
        freshnessResolver.current = resolve;
        setFreshnessChapters(result.staleChapters);
        setIsFreshnessOpen(true);
      });
    },
    []
  );

  const settleFreshness = (proceed: boolean) => {
    setIsFreshnessOpen(false);
    setFreshnessChapters([]);
    const resolver = freshnessResolver.current;
    freshnessResolver.current = null;
    resolver?.(proceed);
  };

  const handleUpdateBibleAndContinue = async () => {
    const book = useBookStore.getState().currentBook;
    // Предохранитель: при внешнем «Мире» API-актуализации не существует —
    // Библию обновляет ручной этап в бесплатном чате.
    if (!book || launchWorldChannel(book) === 'external') {
      toast.info('Библию обновляет этап «Мир» в бесплатном чате — запустите его вручную.');
      settleFreshness(false);
      return;
    }

    setIsBibleUpdating(true);
    try {
      await actualizeBible(book, freshnessChapters);
      showSuccess('Библия обновлена и синхронизирована');
    } catch (e) {
      reportAgentError(e, 'Ошибка обновления Библии');
    } finally {
      setIsBibleUpdating(false);
      settleFreshness(true);
    }
  };

  /**
   * После того как текст лёг в главу (программная запись Writer), Библия могла
   * отстать. Показываем тот же диалог свежести, что и pre-flight: пользователь сам
   * решает, обновить Библию сразу или продолжить как есть. При «Мире» в
   * пайплайне это тихий выход — правило одно на оба входа.
   */
  const triggerBibleFreshnessAfterWrite = () => {
    void ensureBibleFresh({ flush: false });
  };

  return {
    primary,
    hasKey,
    isBusy,
    setIsBusy: setManualBusy,
    busyAgentName,
    setBusyAgentName,
    agentError,
    setAgentError,
    streamHandler,
    reportAgentError,
    emptyOutputMessage,
    checkKeyBeforeRun,
    ensureBibleFresh,
    triggerBibleFreshnessAfterWrite,
    freshnessChapters,
    freshnessChannel,
    isFreshnessOpen,
    setIsFreshnessOpen,
    isBibleUpdating,
    settleFreshness,
    handleUpdateBibleAndContinue,
  };
}

export type RunContext = ReturnType<typeof useRunContext>;
