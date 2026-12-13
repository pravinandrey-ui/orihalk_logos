/**
 * Эфемерный стор прогона непрерывной генерации.
 *
 * Персиста нет намеренно: прогон — сессия. Прогресс, таймлайн, статус, ошибка,
 * журнал событий, длительности этапов и последние правки ревизии живут в памяти
 * вкладки; правила переходов таймлайна остаются в чистом
 * `hooks/continuousRunTimeline`, стор — тонкая оболочка. Паузы
 * (`hooks/continuousPauses`) тоже сессионные и в книгу не пишутся.
 *
 * **Почему новых ключей хранения нет.** Инвариант «новый ключ = два решения»
 * (`utils/storageKeys.ts` + `utils/workspaceTransfer.ts`) здесь не срабатывает
 * осознанно: после перезагрузки прогона всё равно не существует, бэкап от этого
 * не пухнет, а схема книги не меняется ни на поле.
 *
 * Вынос из `useState` хука — не косметика: монитор прогона (`RunDock`,
 * `RunMonitorContent`) подписан на стор и не ререндерит весь хук на каждый шаг.
 */
import { create } from 'zustand';
import type { ExtractedEntityDiff } from '../types/agent';
import type { GenerationChannel } from '../types/book';
import type { RunTimelineChapter } from '../hooks/continuousRunTimeline';
import type { AnalysisResult } from '../utils/revisionBrief';
import {
  appendRunEvent,
  createRunEvent,
  levelForKind,
  type RunEvent,
  type RunEventInput,
} from '../utils/runEvents';
import type { RevisionDiff } from '../utils/revisionDiff';
import type { RevisionReviewState } from '../types/revision';
import { countDiffItems, mergeEntityDiffs } from '../types/revision';

/** Замечания analysis-этапов текущей главы прогона — вкладка «Замечания» дока. */
export interface ChapterInsights {
  chapterNumber: number;
  results: AnalysisResult[];
}

export interface ContinuousProgress {
  chapterNumber: number;
  /** 1-based номер главы внутри прогона — для чипа «Глава 2/4». */
  chapterIndex: number;
  /** id активного этапа пайплайна. */
  step: string | null;
  /** Подпись активного этапа. */
  stepLabel: string | null;
  /** Номер активного этапа главы (1-based) и сколько этапов в главе. */
  stepIndex: number;
  stepTotal: number;
  completedChapters: number;
  totalChapters: number;
  /** Канал текущего прогона — показывается в чипе `ActionBar`. */
  channel: GenerationChannel;
  /** Таймлайн глав × этапов: модель для монитора прогона. */
  timeline: RunTimelineChapter[];
  /** Момент старта прогона — монитор считает по нему длительность. */
  startedAt: number;
}

type ProgressUpdater =
  | ContinuousProgress
  | null
  | ((previous: ContinuousProgress | null) => ContinuousProgress | null);

/** Сколько запросов прогона держим в памяти: список живёт до конца сессии. */
export const RUN_CALL_LIMIT = 200;

export type RunCallStatus = 'success' | 'error' | 'aborted';

/**
 * Одна строка лога вызовов прогона.
 *
 * Это **проекция** записи журнала API (`finishRequest`/`failRequest`), а не
 * второй путь записи: строка собирается в том же шве (`utils/runCalls.ts`),
 * где закрывается запрос. Полная запись по-прежнему одна — в истории API.
 */
export interface RunCallRow {
  /** id записи журнала API — по нему строку можно сопоставить с историей. */
  id: string;
  at: number;
  agentName: string;
  provider: string;
  model: string;
  durationMs: number;
  totalTokens: number;
  status: RunCallStatus;
  /** Служебный агент (паспорт главы, компактор, финализатор, адаптер). */
  service: boolean;
}

/**
 * Сколько длился этап. Живёт в сессии: это измерение прогона, а не свойство
 * книги, и в промпты не уезжает (инвариант «никаких цифр в system»).
 */
interface StageTiming {
  chapterNumber: number;
  stageId: string;
  label: string;
  durationMs: number;
  /** Момент завершения этапа. */
  at: number;
}

/**
 * Накопленный дифф Библии за прогон.
 *
 * Это **журнал факта**, а не второй путь записи: применяет дифф по-прежнему
 * `applyEntityDiff` на этапе «Мир», здесь только склейка для карточки «что
 * изменилось за прогон». Сбрасывается стартом и закрытием прогона.
 */
export interface RunEntities {
  /** Склейка по всем главам прогона (`mergeEntityDiffs`) — вход диалога «что изменилось». */
  diff: ExtractedEntityDiff;
  /** Главы, которые принесли изменения: подпись «за 4 главы». */
  chapters: number[];
  /**
   * Дифф по главам: итог главы показывает свои линии («закрыто 1 · открыто 2»),
   * а не счётчики всего прогона. Тот же журнал факта, просто не слитый.
   */
  byChapter: Record<number, ExtractedEntityDiff>;
}

/** Активный этап: из него считаются длительности и события журнала. */
interface ActiveStage {
  chapterNumber: number;
  stageId: string;
  label: string;
  startedAt: number;
}

/** Первый идущий этап таймлайна: прогон последовательный, он всегда один. */
function findActiveStage(timeline: RunTimelineChapter[]): Omit<ActiveStage, 'startedAt'> | null {
  for (const row of timeline) {
    if (row.status !== 'running') continue;
    const stage = row.stages.find(cell => cell.status === 'running');
    if (stage) {
      return { chapterNumber: row.chapterNumber, stageId: stage.stageId, label: stage.label };
    }
  }
  return null;
}

interface RunState {
  isRunning: boolean;
  /**
   * Автор нажал «Стоп», но цикл ещё не дошёл до `finally`. Прогон уже не
   * работает — поэтому закрыть его можно, не дожидаясь полного сброса.
   */
  stopping: boolean;
  progress: ContinuousProgress | null;
  timeline: RunTimelineChapter[];
  startedAt: number;
  statusMessage: string | null;
  error: string | null;
  chapterInsights: ChapterInsights | null;
  /**
   * «Указание на прогон»: сессионное влияние автора, в книгу не пишется.
   * Живёт здесь, потому что его видят и промпт этапа, и чип в шапке монитора,
   * и внешний чат — три места, которые не связаны деревом пропсов.
   */
  runDirective: string | null;
  /**
   * Жёсткий лимит токенов текущего прогона. Сессионный: приходит из диалога
   * генерации, не переписывает привычку устройства.
   */
  runTokenLimit: number | null;
  /** Дифф Библии за прогон: карточка «что изменилось» без второго диалога. */
  runEntities: RunEntities | null;

  /** Журнал прогона: кап `RUN_EVENT_LIMIT`, дедуп по окну (`utils/runEvents`). */
  events: RunEvent[];
  /** Лог вызовов прогона: проекция записей журнала API, кап `RUN_CALL_LIMIT`. */
  calls: RunCallRow[];
  /** Измеренные длительности этапов текущей сессии — вход для ETA. */
  stageTimings: StageTiming[];
  /** Итог последней ревизии: счётчики и диапазоны подсветки. */
  lastPatches: RevisionDiff | null;
  /**
   * Открытый диалог сравнения ревизии: оригинал-база, правка-ветка, триаж
   * патчей и бюджет. Сессия, а не книга: это решение автора, а не свойство
   * текста, и после перезагрузки его не существует.
   */
  revisionReview: RevisionReviewState | null;
  /** Активный этап: приватное поле прогресса, но нужно для длительностей. */
  activeStage: ActiveStage | null;

  beginRun: (timeline: RunTimelineChapter[], startedAt?: number) => void;
  setRunning: (running: boolean) => void;
  setStopping: (stopping: boolean) => void;
  /** «Стоп» нажат: прогон помечен останавливающимся, подпись — «Останавливаюсь…». */
  stopRun: () => void;
  /** Записать вызов прогона (проекция журнала API). */
  pushRunCall: (row: RunCallRow) => void;
  setProgress: (next: ProgressUpdater) => void;
  setTimeline: (timeline: RunTimelineChapter[]) => void;
  setStatusMessage: (message: string | null) => void;
  setError: (error: string | null) => void;
  setChapterInsights: (insights: ChapterInsights | null) => void;
  /**
   * Дописать результат анализа к текущей главе. Нужен внешнему чату: этап
   * выполнен вручную, но ревизия прогона должна увидеть его замечания.
   */
  appendChapterInsight: (chapterNumber: number, result: AnalysisResult) => void;
  /** Задать или снять указание на прогон (`null` — снято). */
  setRunDirective: (directive: string | null) => void;
  /** Лимит токенов текущего прогона; `null` — без лимита. */
  setRunTokenLimit: (limit: number | null) => void;
  /** Дописать дифф Библии этой главы к агрегату прогона. */
  addEntityChanges: (chapterNumber: number, diff: ExtractedEntityDiff) => void;
  /** Записать событие журнала. Дубль в окне — не пишется. */
  pushRunEvent: (input: RunEventInput) => void;
  clearRunEvents: () => void;
  /** Ручная запись длительности: для этапов, которых нет в таймлайне. */
  recordStageTiming: (timing: Omit<StageTiming, 'at'> & { at?: number }) => void;
  setLastPatches: (patches: RevisionDiff | null) => void;
  /** Открыть/закрыть диалог сравнения ревизии. `null` — закрыт. */
  setRevisionReview: (review: RevisionReviewState | null) => void;
  /** Полный сброс — между прогонами и в тестах. */
  resetRun: () => void;
}

export const useRunStore = create<RunState>()(set => ({
  isRunning: false,
  stopping: false,
  progress: null,
  timeline: [],
  startedAt: 0,
  statusMessage: null,
  error: null,
  chapterInsights: null,
  runDirective: null,
  runTokenLimit: null,
  runEntities: null,
  events: [],
  calls: [],
  stageTimings: [],
  lastPatches: null,
  revisionReview: null,
  activeStage: null,

  beginRun: (timeline, startedAt) => {
    const at = startedAt ?? Date.now();
    set({
      isRunning: true,
      stopping: false,
      timeline,
      startedAt: at,
      progress: null,
      statusMessage: null,
      error: null,
      chapterInsights: null,
      calls: [],
      events: appendRunEvent(
        [],
        createRunEvent({ kind: 'start', text: 'Прогон запущен', at })
      ),
      stageTimings: [],
      lastPatches: null,
      revisionReview: null,
      activeStage: null,
      runEntities: null,
    });
  },

  setRunning: running => set({ isRunning: running }),

  setStopping: stopping => set({ stopping }),

  stopRun: () =>
    set({ stopping: true, statusMessage: 'Останавливаюсь…' }),

  pushRunCall: row =>
    set(state => {
      const calls = [...state.calls, row];
      return { calls: calls.length > RUN_CALL_LIMIT ? calls.slice(-RUN_CALL_LIMIT) : calls };
    }),

  setProgress: next =>
    set(state => ({
      progress: typeof next === 'function' ? next(state.progress) : next,
    })),

  setTimeline: timeline =>
    set(state => {
      const active = findActiveStage(timeline);
      const previous = state.activeStage;
      if (!active) return { timeline, activeStage: null };

      if (
        previous &&
        previous.stageId === active.stageId &&
        previous.chapterNumber === active.chapterNumber
      ) {
        return { timeline };
      }

      const now = Date.now();
      let events = state.events;
      let stageTimings = state.stageTimings;

      // Предыдущий этап закончился: его длительность — факт для ETA и журнала.
      if (previous) {
        const durationMs = Math.max(0, now - previous.startedAt);
        stageTimings = [
          ...stageTimings,
          {
            chapterNumber: previous.chapterNumber,
            stageId: previous.stageId,
            label: previous.label,
            durationMs,
            at: now,
          },
        ];
        events = appendRunEvent(
          events,
          createRunEvent({
            kind: 'stage',
            level: 'info',
            text: `Этап «${previous.label}» · глава ${previous.chapterNumber}`,
            chapterNumber: previous.chapterNumber,
            at: now,
            durationMs,
          })
        );
      }

      return {
        timeline,
        activeStage: { ...active, startedAt: now },
        events,
        stageTimings,
      };
    }),

  setStatusMessage: message => set({ statusMessage: message }),

  setError: error => {
    set(state => ({
      error,
      ...(error
        ? {
            events: appendRunEvent(
              state.events,
              createRunEvent({ kind: 'error', text: error, level: levelForKind('error') })
            ),
          }
        : {}),
    }));
  },

  setChapterInsights: insights => set({ chapterInsights: insights }),

  appendChapterInsight: (chapterNumber, result) =>
    set(state => {
      const current =
        state.chapterInsights?.chapterNumber === chapterNumber
          ? state.chapterInsights.results
          : [];
      // Один и тот же ответ не должен двоиться: ручное применение может
      // повториться после закрытия/переоткрытия диалога.
      const exists = current.some(
        item => item.agentId === result.agentId && item.text === result.text
      );
      if (exists) return state;
      return {
        chapterInsights: { chapterNumber, results: [...current, result] },
      };
    }),

  setRunDirective: directive => set({ runDirective: directive?.trim() || null }),

  setRunTokenLimit: limit =>
    set({
      runTokenLimit:
        typeof limit === 'number' && Number.isFinite(limit) && limit > 0
          ? Math.round(limit)
          : null,
    }),

  addEntityChanges: (chapterNumber, diff) =>
    set(state => {
      // Пустой дифф Хранителя мира — валидный успех: склеивать нечего, но и
      // «глава изменила Библию» писать в агрегат нельзя.
      if (countDiffItems(diff) === 0) return state;
      const previous = state.runEntities;
      const chapterDiff = previous?.byChapter[chapterNumber];
      return {
        runEntities: {
          diff: previous ? mergeEntityDiffs(previous.diff, diff) : diff,
          chapters: previous?.chapters.includes(chapterNumber)
            ? previous.chapters
            : [...(previous?.chapters ?? []), chapterNumber],
          byChapter: {
            ...(previous?.byChapter ?? {}),
            // «Мир» может отработать по главе дважды (после ревизии) — диффы
            // склеиваем, а не перезаписываем: второй проход не отменяет первый.
            [chapterNumber]: chapterDiff ? mergeEntityDiffs(chapterDiff, diff) : diff,
          },
        },
      };
    }),

  pushRunEvent: input =>
    set(state => ({ events: appendRunEvent(state.events, createRunEvent(input)) })),

  clearRunEvents: () => set({ events: [] }),

  recordStageTiming: timing =>
    set(state => ({
      stageTimings: [...state.stageTimings, { ...timing, at: timing.at ?? Date.now() }],
    })),

  setLastPatches: patches => set({ lastPatches: patches }),

  setRevisionReview: review => set({ revisionReview: review }),

  resetRun: () =>
    set({
      isRunning: false,
      stopping: false,
      progress: null,
      timeline: [],
      startedAt: 0,
      statusMessage: null,
      error: null,
      chapterInsights: null,
      events: [],
      calls: [],
      stageTimings: [],
      lastPatches: null,
      revisionReview: null,
      activeStage: null,
      runDirective: null,
  runTokenLimit: null,
      runEntities: null,
    }),
}));

/** Императивный доступ: события пишут и хуки, и обработчики вне React-дерева. */
export function pushRunEvent(input: RunEventInput): void {
  useRunStore.getState().pushRunEvent(input);
}
