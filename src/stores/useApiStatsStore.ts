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

/**
 * Батч параллельных запросов (аналитический форк).
 *
 * `startRequest` по умолчанию прерывает предыдущий запрос: это защита от
 * двойного клика ручного запуска. Но форк намеренно запускает 2–3 этапа
 * одновременно, и та же защита обрывала бы соседей. Счётчик включает
 * «не прерывать предыдущий» только внутри явного батча; вне его поведение
 * прежнее. Счётчик, а не флаг, потому что батчи могут вкладываться.
 */
let parallelRequestDepth = 0;

export function beginParallelRequestBatch(): void {
  parallelRequestDepth += 1;
}

export function endParallelRequestBatch(): void {
  parallelRequestDepth = Math.max(0, parallelRequestDepth - 1);
}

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

  // Non-persisted active request state. `activeRequest` — последний для UI,
  // `activeRequests` — все параллельные вызовы (аналитический форк).
  activeRequest: ActiveRequestInfo | null;
  activeRequests: Record<string, ActiveRequestInfo>;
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
  ) => { controller: AbortController; id: string };
  /** Зафиксировать полное описание отправляемого запроса. */
  attachRequestInfo: (info: ApiCallRequestInfo, requestId?: string) => void;
  /**
   * Перевести активный запрос в новую фазу (с записью в историю переходов).
   * Если запрос уже завершён — фаза достраивается у последней закрытой записи
   * (так JSON-агент фиксирует «Разбор»/«Готово» после получения ответа).
   */
  setPhase: (phase: ApiPhase, requestId?: string) => void;
  /** Учесть очередной фрагмент ответа (фаза «Получение», счётчик символов). */
  noteResponseChunk: (length: number, requestId?: string) => void;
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
    responseText?: string,
    requestId?: string
  ) => void;
  failRequest: (
    error: string,
    isAborted?: boolean,
    responseText?: string,
    requestId?: string
  ) => void;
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
      activeRequests: {},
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
        // Вне параллельного батча новый запрос прерывает предыдущий (защита от
        // двойного ручного запуска). Внутри форка соседние этапы — не «предыдущий
        // запрос», а часть одного задания: их обрывать нельзя.
        const prev = get().activeRequest;
        if (prev && parallelRequestDepth === 0) {
          try {
            prev.abortController.abort();
          } catch { /* abort() не бросает: прерываем предыдущий запрос молча */ }
        }

        const controller = new AbortController();
        const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        // Хвост прошлого запроса не должен попасть в превью нового.
        streamCoalescer.reset();

        const info: ActiveRequestInfo = {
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
        };

        set(state => ({
          streamBuffer: '',
          lastFinishedId: null,
          activeRequest: info,
          activeRequests: { ...state.activeRequests, [requestId]: info },
        }));

        return { controller, id: requestId };
      },

      attachRequestInfo: (info: ApiCallRequestInfo, requestId) => {
        const active = requestId
          ? get().activeRequests[requestId]
          : get().activeRequest;
        if (!active) return;
        const next = { ...active, request: info };
        set(state => ({
          activeRequest:
            state.activeRequest?.id === next.id ? next : state.activeRequest,
          activeRequests: { ...state.activeRequests, [next.id]: next },
        }));
      },

      setPhase: (phase: ApiPhase, requestId) => {
        const active = requestId
          ? get().activeRequests[requestId]
          : get().activeRequest;
        if (active) {
          const next = {
            ...active,
            phase,
            phases: appendPhase(active.phases, phase),
          };
          set(state => ({
            activeRequest: state.activeRequest?.id === next.id ? next : state.activeRequest,
            activeRequests: { ...state.activeRequests, [next.id]: next },
          }));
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

      finishRequest: (tokens, responseText, requestId) => {
        // Хвост потока должен попасть в фазы до сборки записи.
        get().flushStream();
        const state = get();
        const active = requestId
          ? state.activeRequests[requestId]
          : state.activeRequest;
        // Сборка записи и приращения агрегата книги — в `apiStatsJournal`.
        const built = active ? buildSuccessRecord(active, tokens, responseText) : null;
        const record = built?.record ?? null;
        const requests = { ...state.activeRequests };
        if (active) delete requests[active.id];
        // UI показывает последний активный запрос; при параллельном форке после
        // закрытия одного из них остаётся живой сосед, а не пустой оверлей.
        const nextActive =
          state.activeRequest && state.activeRequest.id !== active?.id
            ? state.activeRequest
            : (Object.values(requests).at(-1) ?? null);

        set(current => ({
          activeRequest: nextActive,
          activeRequests: requests,
          streamBuffer: '',
          lastFinishedId: record?.id ?? null,
          totalRequests: current.totalRequests + 1,
          successfulRequests: current.successfulRequests + 1,
          promptTokens: current.promptTokens + (record?.promptTokens ?? 0),
          completionTokens: current.completionTokens + (record?.completionTokens ?? 0),
          totalTokens: current.totalTokens + (record?.totalTokens ?? 0),
          cachedPromptTokens: current.cachedPromptTokens + (record?.cachedPromptTokens ?? 0),
          savedTokens: current.savedTokens + (built?.spend.savedTokens ?? 0),
          byBook:
            built && record
              ? withBookSpend(current.byBook, record.bookId, built.spend)
              : current.byBook,
          history: record ? capHistory([record, ...current.history]) : current.history,
        }));
      },

      failRequest: (errorMessage, isAborted = false, responseText, requestId) => {
        // Сбой закрывает запрос: недописанный хвост фиксируем в фазах.
        get().flushStream();
        const state = get();
        const active = requestId
          ? state.activeRequests[requestId]
          : state.activeRequest;
        // Повторный failRequest после abort (llmClient ловит уже оборванный
        // запрос) не должен холостым счётчиком удваивать failedRequests.
        if (!active) return;
        const built = buildFailureRecord(active, errorMessage, isAborted, responseText);
        const record = built?.record ?? null;
        const requests = { ...state.activeRequests };
        if (active) delete requests[active.id];
        const nextActive =
          state.activeRequest && state.activeRequest.id !== active?.id
            ? state.activeRequest
            : (Object.values(requests).at(-1) ?? null);

        set(current => ({
          activeRequest: nextActive,
          activeRequests: requests,
          streamBuffer: '',
          lastFinishedId: record?.id ?? null,
          totalRequests: current.totalRequests + 1,
          failedRequests: current.failedRequests + 1,
          byBook:
            built && record
              ? withBookSpend(current.byBook, record.bookId, built.spend)
              : current.byBook,
          history: record ? capHistory([record, ...current.history]) : current.history,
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
        // Форк держит несколько запросов одновременно: «Стоп» должен оборвать
        // все, иначе соседние этапы продолжат тратить токены после остановки.
        const requests = Object.values(get().activeRequests);
        const fallback = get().activeRequest;
        const targets = requests.length > 0 ? requests : fallback ? [fallback] : [];
        for (const request of targets) {
          try {
            request.abortController.abort();
          } catch { /* abort() не бросает: отмена не должна мешать ответу пользователю */ }
        }
        for (const request of targets) {
          get().failRequest('Запрос отменен пользователем', true, undefined, request.id);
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
          activeRequest: null,
          activeRequests: {},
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
