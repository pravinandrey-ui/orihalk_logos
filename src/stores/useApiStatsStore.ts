import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { zustandStorage } from '../utils/storage/zustandStorage';
import { createStreamCoalescer, type StreamBatch } from '../utils/streamCoalescer';
import type { LLMProvider } from '../types/api';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { API_STATS_SCHEMA_VERSION, migrateApiStats } from '../utils/storageMigrations';
import { withBookSpend, type BookSpend } from '../utils/bookSpend';
import {
  appendPhase,
  buildExternalRecord,
  buildFailureRecord,
  buildSuccessRecord,
  capHistory,
  type ApiCallPhaseEntry,
  type ApiCallRecord,
  type ApiCallRequestInfo,
  type ApiPhase,
} from './apiStatsJournal';

// Публичные имена остаются на сторе: так импортируют компоненты и тесты.
export { API_HISTORY_LIMIT, MAX_RECORD_REQUEST_CHARS, MAX_RECORD_RESPONSE_CHARS } from './apiStatsJournal';
export type { ApiCallPhaseEntry, ApiCallRecord, ApiCallRequestInfo, ApiPhase } from './apiStatsJournal';

/** Короткие подписи фаз для бейджа в оверлее и журнале. */
export const API_PHASE_LABELS: Record<ApiPhase, string> = {
  prepare: 'Подготовка',
  request: 'Запрос',
  awaiting: 'Ожидание',
  receiving: 'Получение',
  parsing: 'Разбор',
  done: 'Готово',
  error: 'Ошибка',
  aborted: 'Отменено',
};

export interface ActiveRequestInfo {
  id: string;
  agentName: string;
  /** Книга, из которой пришёл вызов: агрегат `byBook` обновляется по ней. */
  bookId?: string;
  provider: LLMProvider;
  model: string;
  /**
   * Текущая фаза — единственное описание происходящего и для бейджа, и для
   * пояснения (`components/workspace/apiActivityText.ts` считает текст из неё).
   *
   * Текстового поля статуса здесь нет намеренно: прежний `stage` писали по
   * местам вызова и не снимали после перехода фазы, поэтому рядом с бейджем
   * «Ожидание» стоял застывший текст прошлого состояния. Шов «на будущее» без
   * писателя и читателя — это не запас, а второй источник правды.
   */
  phase: ApiPhase;
  phases: ApiCallPhaseEntry[];
  request?: ApiCallRequestInfo;
  /** Сколько символов ответа уже получено (для фазы «Получение»). */
  responseChars: number;
  startedAt: number;
  isStreaming: boolean;
  /** text — живой вывод токенов; json — только индикатор прогресса без сырого текста. */
  streamFormat: 'text' | 'json';
  abortController: AbortController;
}

interface ApiStatsState {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Накопленные кэшированные prompt-токены (экономия п.3). */
  cachedPromptTokens: number;
  /**
   * Экономия в токенах: кэш провайдера + внешние этапы. Денег в приложении нет —
   * единственная честная единица учёта это токены.
   */
  savedTokens: number;
  /** Сколько этапов выполнено во внешних чатах (мимо нашего API). */
  externalRequests: number;
  /** Токены, не потраченные на API за счёт внешних этапов. */
  externalTokens: number;
  /** Токены, сэкономленные внешними этапами (то же число в токенах). */
  externalSavedTokens: number;
  /**
   * Персистентный расход по книгам. Журнал ограничен 30 записями, поэтому
   * суммы по книге живут отдельным агрегатом, а не считаются из истории.
   */
  byBook: Record<string, BookSpend>;
  history: ApiCallRecord[];

  // Non-persisted active request state
  activeRequest: ActiveRequestInfo | null;
  /** Живой буфер стриминга (не персистится) */
  streamBuffer: string;
  /** id только что завершённой записи — чтобы достроить фазы после finishRequest. */
  lastFinishedId: string | null;

  // Actions
  startRequest: (
    agentName: string,
    provider: LLMProvider,
    model: string,
    isStreaming?: boolean,
    streamFormat?: 'text' | 'json',
    /** Книга вызова: по ней обновляется агрегат `byBook`. */
    bookId?: string
  ) => AbortController;
  /** Зафиксировать полное описание отправляемого запроса. */
  attachRequestInfo: (info: ApiCallRequestInfo) => void;
  /**
   * Перевести активный запрос в новую фазу (с записью в историю переходов).
   * Если запрос уже завершён — фаза достраивается у последней закрытой записи
   * (так JSON-агент фиксирует «Разбор»/«Готово» после получения ответа).
   */
  setPhase: (phase: ApiPhase) => void;
  /** Учесть очередной фрагмент ответа (фаза «Получение», счётчик символов). */
  noteResponseChunk: (length: number) => void;
  appendStreamChunk: (chunk: string) => void;
  /**
   * Зафиксировать накопленный за кадр батч: один `set` вместо `set` на чанк.
   * Обновляет буфер превью, счётчик символов и фазу «Получение» вместе.
   */
  commitStreamBatch: (batch: StreamBatch) => void;
  /** Сбросить хвост потока немедленно (финиш, сбой, `pagehide`). */
  flushStream: () => void;
  clearStream: () => void;
  finishRequest: (
    tokens?: {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
      cachedPromptTokens?: number;
    },
    responseText?: string
  ) => void;
  failRequest: (error: string, isAborted?: boolean, responseText?: string) => void;
  abortActiveRequest: () => void;
  /**
   * Зафиксировать внешний вызов (этап выполнен вручную во внешнем чате).
   * Активного запроса нет, поэтому запись пишется сразу: с нашего API не
   * списано ничего, а сэкономленные токены — это токены этапа.
   */
  recordExternalCall: (params: {
    agentName: string;
    agentId: string;
    provider: LLMProvider | string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    durationMs: number;
    chapterNumber?: number;
    /** Книга этапа: внешние вызовы тоже входят в расход книги. */
    bookId?: string;
  }) => void;
  resetStats: () => void;
  clearHistory: () => void;
  /**
   * Заменяет журнал вызовов импортированными записями (например, из бэкапа
   * пространства или книг). Невалидные записи отбрасываются, лимиты журнала
   * применяются те же, что и при обычной записи.
   */
  importJournal: (records: unknown) => void;
}

const MAX_STREAM_BUFFER = 4000;

/**
 * Поток токенов копится в коалесцере и попадает в стор не чаще кадра.
 * Ссылка на стор появляется сразу после `create` — методы используют её лениво.
 */
let apiStoreRef: { getState: () => ApiStatsState } | null = null;
const streamCoalescer = createStreamCoalescer(batch => {
  apiStoreRef?.getState().commitStreamBatch(batch);
});

export const useApiStatsStore = create<ApiStatsState>()(
  persist(
    (set, get) => ({
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      cachedPromptTokens: 0,
      savedTokens: 0,
      externalRequests: 0,
      externalTokens: 0,
      externalSavedTokens: 0,
      byBook: {},
      history: [],
      activeRequest: null,
      streamBuffer: '',
      lastFinishedId: null,

      startRequest: (
        agentName,
        provider,
        model,
        isStreaming = false,
        streamFormat = 'text',
        bookId
      ) => {
        // Abort previous active request if any exists
        const prev = get().activeRequest;
        if (prev) {
          try {
            prev.abortController.abort();
          } catch { /* abort() не бросает: прерываем предыдущий запрос молча */ }
        }

        const controller = new AbortController();
        const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        // Хвост прошлого запроса не должен попасть в превью нового.
        streamCoalescer.reset();

        set({
          streamBuffer: '',
          lastFinishedId: null,
          activeRequest: {
            id: requestId,
            agentName,
            bookId,
            provider,
            model,
            phase: 'prepare',
            phases: [{ phase: 'prepare', at: Date.now() }],
            responseChars: 0,
            startedAt: Date.now(),
            isStreaming,
            streamFormat,
            abortController: controller,
          },
        });

        return controller;
      },

      attachRequestInfo: (info: ApiCallRequestInfo) => {
        const active = get().activeRequest;
        if (!active) return;
        set({ activeRequest: { ...active, request: info } });
      },

      setPhase: (phase: ApiPhase) => {
        const active = get().activeRequest;
        if (active) {
          set({
            activeRequest: {
              ...active,
              phase,
              phases: appendPhase(active.phases, phase),
            },
          });
          return;
        }

        // Запрос уже закрыт: достраиваем только пост-фазы у последней завершённой
        // записи (JSON-агент разбирает и валидирует ответ уже после finishRequest).
        if (phase !== 'parsing' && phase !== 'done') return;
        const state = get();
        const head = state.history[0];
        if (!state.lastFinishedId || !head || head.id !== state.lastFinishedId) return;
        set({
          history: [
            { ...head, phases: appendPhase(head.phases || [], phase) },
            ...state.history.slice(1),
          ],
        });
      },

      noteResponseChunk: (length: number) => {
        // Только счётчик: текст приходит через `appendStreamChunk`. Оба потока
        // копятся в одном коалесцере, поэтому в стор уходит один `set` на кадр.
        streamCoalescer.addChars(length);
      },

      appendStreamChunk: (chunk: string) => {
        if (!chunk) return;
        streamCoalescer.push(chunk);
      },

      commitStreamBatch: (batch: StreamBatch) => {
        if (!batch.text && batch.chars === 0) return;
        set(state => {
          const current = state.streamBuffer + batch.text;
          const streamBuffer =
            current.length > MAX_STREAM_BUFFER ? current.slice(-MAX_STREAM_BUFFER) : current;
          const active = state.activeRequest;
          if (!active) return { streamBuffer };
          return {
            streamBuffer,
            activeRequest: {
              ...active,
              phase: 'receiving',
              phases: appendPhase(active.phases, 'receiving'),
              responseChars: active.responseChars + batch.chars,
            },
          };
        });
      },

      flushStream: () => {
        streamCoalescer.flush();
      },

      clearStream: () => {
        streamCoalescer.reset();
        if (get().streamBuffer) set({ streamBuffer: '' });
      },

      finishRequest: (tokens, responseText) => {
        // Хвост потока должен попасть в фазы до сборки записи.
        get().flushStream();
        const active = get().activeRequest;
        // Сборка записи и приращения агрегата книги — в `apiStatsJournal`.
        const built = active ? buildSuccessRecord(active, tokens, responseText) : null;
        const record = built?.record ?? null;

        set(state => ({
          activeRequest: null,
          streamBuffer: '',
          lastFinishedId: record?.id ?? null,
          totalRequests: state.totalRequests + 1,
          successfulRequests: state.successfulRequests + 1,
          promptTokens: state.promptTokens + (record?.promptTokens ?? 0),
          completionTokens: state.completionTokens + (record?.completionTokens ?? 0),
          totalTokens: state.totalTokens + (record?.totalTokens ?? 0),
          cachedPromptTokens: state.cachedPromptTokens + (record?.cachedPromptTokens ?? 0),
          savedTokens: state.savedTokens + (built?.spend.savedTokens ?? 0),
          byBook:
            built && record
              ? withBookSpend(state.byBook, record.bookId, built.spend)
              : state.byBook,
          history: record ? capHistory([record, ...state.history]) : state.history,
        }));
      },

      failRequest: (errorMessage: string, isAborted = false, responseText) => {
        // Сбой закрывает запрос: недописанный хвост фиксируем в фазах.
        get().flushStream();
        const active = get().activeRequest;
        const built = active
          ? buildFailureRecord(active, errorMessage, isAborted, responseText)
          : null;
        const record = built?.record ?? null;

        set(state => ({
          activeRequest: null,
          streamBuffer: '',
          lastFinishedId: record?.id ?? null,
          totalRequests: state.totalRequests + 1,
          failedRequests: state.failedRequests + 1,
          byBook:
            built && record
              ? withBookSpend(state.byBook, record.bookId, built.spend)
              : state.byBook,
          history: record ? capHistory([record, ...state.history]) : state.history,
        }));
      },

      recordExternalCall: ({
        agentName,
        provider,
        model,
        promptTokens,
        completionTokens,
        durationMs,
        chapterNumber,
        bookId,
      }) => {
        const { record, spend } = buildExternalRecord({
          agentName,
          provider,
          model,
          promptTokens,
          completionTokens,
          durationMs,
          chapterNumber,
          bookId,
        });

        set(state => ({
          externalRequests: state.externalRequests + 1,
          externalTokens: state.externalTokens + record.totalTokens,
          externalSavedTokens: state.externalSavedTokens + (record.savedTokens ?? 0),
          byBook: withBookSpend(state.byBook, record.bookId, spend),
          history: capHistory([record, ...state.history]),
        }));
      },

      abortActiveRequest: () => {
        const active = get().activeRequest;
        if (active) {
          try {
            active.abortController.abort();
          } catch { /* abort() не бросает: отмена не должна мешать ответу пользователю */ }
          get().failRequest('Запрос отменен пользователем', true);
        }
      },

      resetStats: () => {
        set({
          totalRequests: 0,
          successfulRequests: 0,
          failedRequests: 0,
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          cachedPromptTokens: 0,
          savedTokens: 0,
          externalRequests: 0,
          externalTokens: 0,
          externalSavedTokens: 0,
          byBook: {},
        });
      },

      clearHistory: () => {
        set({ history: [], lastFinishedId: null });
      },

      importJournal: (records: unknown) => {
        if (!Array.isArray(records)) return;
        const valid = records.filter(
          (record): record is ApiCallRecord =>
            !!record &&
            typeof record === 'object' &&
            typeof (record as ApiCallRecord).id === 'string' &&
            typeof (record as ApiCallRecord).timestamp === 'number'
        );
        if (valid.length === 0) return;
        set({ history: capHistory(valid) });
      },
    }),
    {
      name: STORAGE_KEYS.apiStats,
      // Статистика ходит через общий слой хранения (IndexedDB + in-memory кэш).
      storage: createJSONStorage(() => zustandStorage),
      partialize: (state) => ({
        totalRequests: state.totalRequests,
        successfulRequests: state.successfulRequests,
        failedRequests: state.failedRequests,
        promptTokens: state.promptTokens,
        completionTokens: state.completionTokens,
        totalTokens: state.totalTokens,
        cachedPromptTokens: state.cachedPromptTokens,
        savedTokens: state.savedTokens,
        externalRequests: state.externalRequests,
        externalTokens: state.externalTokens,
        externalSavedTokens: state.externalSavedTokens,
        byBook: state.byBook,
        history: state.history,
      }),
      version: API_STATS_SCHEMA_VERSION,
      migrate: (persisted, version) => migrateApiStats(persisted, version),
    }
  )
);

// Коалесцер пуш-ит батчи через ссылку на стор (объявлена до `create`).
apiStoreRef = useApiStatsStore;

// Уход со страницы не должен терять последний кадр потока.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => {
    useApiStatsStore.getState().flushStream();
  });
}
