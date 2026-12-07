/**
 * Состояние мастера импорта сторонней книги: единственный путь правки черновика.
 *
 * **Черновик переживает перезагрузку.** Раньше он жил только в памяти — из
 * опасения удвоить расход квоты вторым экземпляром текста. Опасение верное, но
 * цена оказалась выше: F5 на середине разбора стирал работу. Решение —
 * отдельный ключ `bookImportDraft` с TTL 30 дней и удалением после записи книги
 * (`utils/bookImport/draft.ts`): текст хранится не «навсегда», а до конца
 * работы. Стек отмены разметки (`history`/`future`) остаётся в памяти: это
 * сессия правки, а не данные.
 *
 * Границы глав живут **только** в `markup` (абзацы + марки): `chapters` —
 * производное поле для планировщика наборов, шага анализа и записи книги. Второй
 * путь правки (массив глав) не поддерживается: список и текстовый редактор
 * разметки меняют один и тот же массив марок.
 */
import { create } from 'zustand';
import type {
  BookImportStep,
  ImportAnalysisMode,
  ImportChannel,
  ImportChapterSummary,
  ImportIssue,
  ImportIssueDecision,
  ImportStatus,
  ImportWindow,
  ImportWindowResult,
  ImportedBookMeta,
  ImportedBookResult,
} from '../types/bookImport';
import type {
  ManuscriptMarkup,
  ParsedChapter,
  ParsedManuscript,
  ParseWarning,
} from '../utils/manuscriptImport/types';
import {
  insertMark,
  rebuildStrictMarkup,
  removeMark,
  renameMark,
  setBookStart,
  splitMarkInHalf,
  toggleParagraphHeading,
  withMarks,
} from '../utils/manuscriptImport/markup';
import { chaptersFromMarks } from '../utils/manuscriptImport/markupModel';
import { frontMatterWarning, withWarnings } from '../utils/manuscriptImport/markupPostProcess';
import type { StyleHints } from '../utils/bookImport/styleHints';
import { withDecision } from '../utils/bookImport/issueDecisions';
import { META_WINDOW } from '../utils/bookImport/labels';
import {
  clearDraft,
  saveDraft,
  saveDraftNow,
  type BookImportDraft,
  type DraftInput,
} from '../utils/bookImport/draft';

/** Сколько шагов правки разметки держит отмена: ручная разметка — творческая работа. */
const HISTORY_LIMIT = 20;

interface BookImportState {
  open: boolean;
  step: BookImportStep;
  /** Подтверждение прав на текст: гейт кнопки анализа, не парсинга. */
  rightsConfirmed: boolean;
  manuscript: ParsedManuscript | null;
  /** Источник границ глав: абзацы + марки. */
  markup: ManuscriptMarkup;
  /** Главы — производное от разметки (читают план пачек и запись книги). */
  chapters: ParsedChapter[];
  /** Предупреждения разбора; пересчитываются при пересборке разметки. */
  warnings: ParseWarning[];
  /** Стек отмены правок разметки (в памяти, лимит `HISTORY_LIMIT`). */
  history: ManuscriptMarkup[];
  /** Стек повтора отменённых правок. */
  future: ManuscriptMarkup[];
  /** Позиция чтения в текстовом режиме: переживает переключение вида и шага. */
  scroll: { top: number };
  mode: ImportAnalysisMode;
  channel: ImportChannel;
  status: ImportStatus;
  error: string | null;
  /** Нейтральная заметка (остановка разбора): не ошибка — показ без красного. */
  note: string | null;
  windows: ImportWindow[];
  results: ImportWindowResult[];
  /**
   * Решения автора по замечаниям наборов: `book` (по умолчанию) или `ignored`.
   * Ключ — из `utils/bookImport/issueDecisions.ts`; доставка фильтруется при
   * сборке нагрузки, поэтому сам разбор остаётся полным.
   */
  issueDecisions: Record<string, ImportIssueDecision>;
  /**
   * Просматриваемый набор (только вид). Приём ответа и запуск всегда относятся к
   * `pendingWindow()`: клик по строке — навигация, а не второй способ запуска.
   * `META_WINDOW` (-1) — системный набор «Паспорт книги».
   */
  activeWindow: number;
  /** Вставленный, но ещё не принятый ответ модели: переживает уход с шага. */
  answerDraft: string;
  meta: ImportedBookMeta | null;
  /** Наблюдения стиля по загруженному тексту: черновик шага «Стиль». */
  styleHints: StyleHints | null;
  created: ImportedBookResult | null;

  openImport: () => void;
  /**
   * Закрыть мастер. `keepDraft` (по умолчанию `true`) — работа остаётся на диске:
   * закрытие не стирает разбор. `false` — черновик удаляется («Начать заново»).
   */
  closeImport: (options?: { keepDraft?: boolean }) => void;
  /** Восстановить разбор из сохранённого черновика. */
  hydrate: (draft: BookImportDraft) => void;
  setStep: (step: BookImportStep) => void;
  confirmRights: (value: boolean) => void;
  loadManuscript: (manuscript: ParsedManuscript) => void;
  /** Поставить границу главы на абзаце (текстовый режим разметки). */
  startChapterAt: (paragraph: number) => void;
  /** Убрать границу по номеру главы. */
  removeChapterMark: (index: number) => void;
  renameChapterAt: (index: number, title: string) => void;
  /** «Слить со следующей»: граница следующей главы снимается. */
  mergeChapterAt: (index: number) => void;
  /** «Разделить»: новая граница в середине главы по абзацам. */
  splitChapterAt: (index: number) => void;
  /** «Сделать заголовком» / вернуть строку в текст. */
  toggleHeadingAt: (paragraph: number) => void;
  /** «Книга начинается здесь»: абзацы выше становятся фронт-маттером. */
  setBookStartAt: (paragraph: number) => void;
  /** Отменить последнюю правку разметки. */
  undoMarks: () => void;
  /** Повторить отменённую правку. */
  redoMarks: () => void;
  /** «Вернуть как распарсил»: разметка из разбора файла, без повторного чтения. */
  rebuildFromParsed: () => void;
  /** «Пересобрать только по явным заголовкам»: строгий режим без нового разбора файла. */
  rebuildStrict: () => void;
  setMode: (mode: ImportAnalysisMode) => void;
  setChannel: (channel: ImportChannel) => void;
  setStatus: (status: ImportStatus, error?: string | null) => void;
  setNote: (note: string | null) => void;
  setAnswerDraft: (value: string) => void;
  /**
   * Переключить просмотр на другой набор (или на «Паспорт книги» — `-1`).
   * Ничего не запускает и не принимает.
   */
  focusWindow: (index: number) => void;
  /** Решение по одному замечанию (ключ — `issueKey`). */
  setIssueDecision: (key: string, decision: ImportIssueDecision) => void;
  /** Решение, выведенное из самого замечания: ключ считается на месте. */
  decideIssue: (issue: ImportIssue, decision: ImportIssueDecision) => void;
  startAnalysis: (windows: ImportWindow[]) => void;
  addResult: (result: ImportWindowResult) => void;
  setResults: (results: ImportWindowResult[]) => void;
  setMeta: (meta: ImportedBookMeta) => void;
  setCreated: (result: ImportedBookResult) => void;
  /** Метаданные и результаты, поправленные на шаге «Результат». */
  patchMeta: (patch: Partial<ImportedBookMeta>) => void;
  setStyleHints: (hints: StyleHints) => void;
  patchStyleHints: (patch: Partial<StyleHints>) => void;
  setSummaries: (summaries: ImportChapterSummary[]) => void;
}

const INITIAL = {
  open: false,
  step: 'file' as BookImportStep,
  rightsConfirmed: false,
  manuscript: null,
  markup: { paragraphs: [], marks: [] } as ManuscriptMarkup,
  chapters: [] as ParsedChapter[],
  warnings: [] as ParseWarning[],
  history: [] as ManuscriptMarkup[],
  future: [] as ManuscriptMarkup[],
  scroll: { top: 0 },
  mode: 'fast' as ImportAnalysisMode,
  channel: 'heuristic' as ImportChannel,
  status: 'idle' as ImportStatus,
  error: null,
  note: null,
  windows: [] as ImportWindow[],
  results: [] as ImportWindowResult[],
  issueDecisions: {} as Record<string, ImportIssueDecision>,
  activeWindow: 0,
  answerDraft: '',
  meta: null,
  styleHints: null,
  created: null,
};

/**
 * Предупреждения, которые считаются по текущей разметке, а не приезжают из
 * разбора: после ручной правки они обязаны пересчитаться, иначе шаг «Главы»
 * показывал бы состояние до правки.
 */
function recomputedWarnings(
  warnings: ParseWarning[],
  markup: ManuscriptMarkup,
  chapters: ParsedChapter[]
): ParseWarning[] {
  const base = warnings.filter(
    item => item.code !== 'many-chapters' && item.code !== 'front-matter'
  );
  const front = frontMatterWarning(markup.paragraphs, markup.marks);
  return withWarnings(front ? [...base, front] : base, chapters);
}

/**
 * Правка границ: единственный путь изменения марок.
 *
 * Нарезка меняется — значит, старые пачки, результаты и наблюдения стиля к ней
 * не относятся: сбрасываем их, иначе «Создать книгу» собрала бы книгу из прежних
 * границ. Предыдущее состояние уходит в стек отмены.
 */
function markupPatch(state: BookImportState, markup: ManuscriptMarkup): Partial<BookImportState> {
  if (markup.marks === state.markup.marks && markup.paragraphs === state.markup.paragraphs) {
    return {};
  }
  const chapters = chaptersFromMarks(markup.paragraphs, markup.marks);
  return {
    markup,
    chapters,
    warnings: recomputedWarnings(state.warnings, markup, chapters),
    history: [...state.history, state.markup].slice(-HISTORY_LIMIT),
    future: [],
    results: [],
    windows: [],
    // Замечания принадлежат разбору прежней нарезки: вместе с ним уходят и
    // решения по ним, иначе «в книгу / игнорировать» переехали бы на другие
    // замечания (ключ совпал бы случайно).
    issueDecisions: {},
    activeWindow: 0,
    status: 'idle',
    error: null,
    meta: null,
    styleHints: null,
  };
}

/** Возврат к состоянию из стека отмены/повтора. */
function restorePatch(
  state: BookImportState,
  markup: ManuscriptMarkup,
  history: ManuscriptMarkup[],
  future: ManuscriptMarkup[]
): Partial<BookImportState> {
  const chapters = chaptersFromMarks(markup.paragraphs, markup.marks);
  return {
    markup,
    chapters,
    warnings: recomputedWarnings(state.warnings, markup, chapters),
    history,
    future,
    results: [],
    windows: [],
    issueDecisions: {},
    activeWindow: 0,
    status: 'idle',
    error: null,
    meta: null,
    styleHints: null,
  };
}

/** Подмножество стора, которое уезжает в черновик: без `chapters` и стека отмены. */
function toDraftInput(state: BookImportState): DraftInput {
  return {
    step: state.step,
    rightsConfirmed: state.rightsConfirmed,
    mode: state.mode,
    channel: state.channel,
    status: state.status,
    markup: state.markup,
    manuscript: state.manuscript,
    windows: state.windows,
    results: state.results,
    issueDecisions: state.issueDecisions,
    activeWindow: state.activeWindow,
    meta: state.meta,
    styleHints: state.styleHints,
    answerDraft: state.answerDraft,
  };
}

export const useBookImportStore = create<BookImportState>((set, get) => ({
  ...INITIAL,

  /**
   * Открыть мастер. Живой разбор продолжается, а не начинается заново: закрытие
   * — это «свернуть», поэтому состояние в памяти остаётся (см. `closeImport`).
   */
  openImport: () =>
    set(state => (state.manuscript ? { open: true } : { ...INITIAL, open: true })),

  closeImport: options =>
    set(state => {
      // Закрытие не стирает работу: черновик уже на диске (или сохраняется
      // сейчас — вставленный ответ не должен ждать дебаунса). У шага «Готово»
      // работы больше нет: книга записана, черновик удалён.
      if (state.manuscript && state.step !== 'done' && options?.keepDraft !== false) {
        saveDraftNow(toDraftInput(state));
      }
      if (options?.keepDraft === false) {
        clearDraft();
        return { ...INITIAL, open: false };
      }
      // «Свернуть», а не «оборвать»: прогон в `utils/bookImport/run.ts` пишет в
      // этот же стор, поэтому результат не теряется, а повторное открытие
      // показывает реальное состояние (шаг, наборы, замечания).
      return state.manuscript ? { open: false } : { ...INITIAL, open: false };
    }),

  hydrate: draft =>
    set(() => {
      const manuscript: ParsedManuscript = {
        format: draft.manuscript.format,
        fileName: draft.manuscript.fileName,
        bytes: draft.manuscript.bytes,
        chars: draft.manuscript.chars,
        suggestedTitle: draft.manuscript.suggestedTitle,
        ...(draft.manuscript.suggestedGenre
          ? { suggestedGenre: draft.manuscript.suggestedGenre }
          : {}),
        chapters: [],
        markup: draft.markup,
        warnings: draft.manuscript.warnings,
      };
      // Главы — производное от марок: в черновике их нет намеренно.
      const chapters = chaptersFromMarks(draft.markup.paragraphs, draft.markup.marks);
      manuscript.chapters = chapters;
      return {
        // Живых запросов после перезагрузки нет: прогон восстанавливается паузой.
        open: true,
        step: draft.step === 'done' ? 'review' : draft.step,
        rightsConfirmed: draft.rightsConfirmed,
        mode: draft.mode,
        channel: draft.channel,
        status: draft.status === 'error' ? 'paused' : draft.status,
        error: null,
        note: null,
        manuscript,
        markup: draft.markup,
        chapters,
        warnings: recomputedWarnings(manuscript.warnings, draft.markup, chapters),
        history: [],
        future: [],
        scroll: { top: 0 },
        windows: draft.windows,
        results: draft.results,
        issueDecisions: draft.issueDecisions ?? {},
        activeWindow: draft.activeWindow,
        answerDraft: draft.answerDraft,
        meta: draft.meta,
        styleHints: draft.styleHints,
        created: null,
      };
    }),

  setStep: step => set({ step, error: null, note: null }),

  confirmRights: rightsConfirmed => set({ rightsConfirmed }),

  loadManuscript: manuscript =>
    set({
      manuscript,
      markup: manuscript.markup,
      chapters: manuscript.chapters,
      warnings: manuscript.warnings,
      history: [],
      future: [],
      scroll: { top: 0 },
      // Шаг «Главы» даже при единственной главе: там живут предупреждения парсера
      // и правка границ. Прыжок сразу к анализу прятал бы и то, и другое.
      step: 'chapters',
      error: null,
      status: 'idle',
      results: [],
      windows: [],
      issueDecisions: {},
      activeWindow: 0,
      meta: null,
      styleHints: null,
      created: null,
    }),

  startChapterAt: paragraph =>
    set(state => markupPatch(state, withMarks(state.markup.paragraphs, insertMark(state.markup.marks, paragraph)))),

  removeChapterMark: index =>
    set(state => markupPatch(state, withMarks(state.markup.paragraphs, removeMark(state.markup.marks, index)))),

  renameChapterAt: (index, title) =>
    set(state => {
      const marks = renameMark(state.markup.marks, index, title);
      if (marks === state.markup.marks) return {};
      // Нарезка не изменилась: результаты анализа и наблюдения стиля остаются.
      return {
        markup: withMarks(state.markup.paragraphs, marks),
        chapters: chaptersFromMarks(state.markup.paragraphs, marks),
      };
    }),

  mergeChapterAt: index =>
    set(state => markupPatch(state, withMarks(state.markup.paragraphs, removeMark(state.markup.marks, index + 1)))),

  splitChapterAt: index =>
    set(state =>
      markupPatch(
        state,
        withMarks(
          state.markup.paragraphs,
          splitMarkInHalf(state.markup.paragraphs, state.markup.marks, index)
        )
      )
    ),

  toggleHeadingAt: paragraph =>
    set(state => markupPatch(state, toggleParagraphHeading(state.markup, paragraph))),

  setBookStartAt: paragraph =>
    set(state => markupPatch(state, withMarks(state.markup.paragraphs, setBookStart(state.markup.marks, paragraph)))),

  undoMarks: () =>
    set(state => {
      const previous = state.history[state.history.length - 1];
      if (!previous) return {};
      return restorePatch(
        state,
        previous,
        state.history.slice(0, -1),
        [state.markup, ...state.future].slice(0, HISTORY_LIMIT)
      );
    }),

  redoMarks: () =>
    set(state => {
      const next = state.future[0];
      if (!next) return {};
      return restorePatch(
        state,
        next,
        [...state.history, state.markup].slice(-HISTORY_LIMIT),
        state.future.slice(1)
      );
    }),

  rebuildFromParsed: () =>
    set(state => {
      if (!state.manuscript) return {};
      return {
        markup: state.manuscript.markup,
        chapters: state.manuscript.chapters,
        warnings: state.manuscript.warnings,
        history: [],
        future: [],
        results: [],
        windows: [],
        issueDecisions: {},
        activeWindow: 0,
        status: 'idle',
        error: null,
        meta: null,
        styleHints: null,
      };
    }),

  rebuildStrict: () => {
    const state = get();
    if (!state.manuscript) return;
    const next = rebuildStrictMarkup(state.markup.paragraphs, { format: state.manuscript.format });
    set({
      markup: next.markup,
      chapters: next.chapters,
      warnings: next.warnings,
      history: [...state.history, state.markup].slice(-HISTORY_LIMIT),
      future: [],
      results: [],
      windows: [],
      issueDecisions: {},
      activeWindow: 0,
      status: 'idle',
      error: null,
      meta: null,
      styleHints: null,
    });
  },

  setMode: mode => set({ mode }),

  setChannel: channel => set({ channel }),

  setStatus: (status, error) =>
    set(state => ({ status, error: error === undefined ? state.error : error })),

  setNote: note => set({ note }),

  setAnswerDraft: answerDraft => set({ answerDraft }),

  focusWindow: index =>
    set(state =>
      index === META_WINDOW || (index >= 0 && index < state.windows.length)
        ? { activeWindow: index }
        : {}
    ),

  setIssueDecision: (key, decision) =>
    set(state => ({ issueDecisions: { ...state.issueDecisions, [key]: decision } })),

  decideIssue: (issue, decision) =>
    set(state => ({ issueDecisions: withDecision(state.issueDecisions, issue, decision) })),

  startAnalysis: windows =>
    set({
      windows,
      results: [],
      issueDecisions: {},
      activeWindow: 0,
      status: 'running',
      error: null,
      note: null,
      answerDraft: '',
      step: 'analysis',
    }),

  addResult: result =>
    set(state => {
      const results = [
        ...state.results.filter(item => item.index !== result.index),
        result,
      ].sort((a, b) => a.index - b.index);
      const finished = result.index + 1 >= state.windows.length;
      return {
        results,
        // Последний набор принят — панель сама переходит на «Паспорт книги»:
        // иначе автору пришлось бы догадываться, что осталось ещё действие.
        activeWindow: finished
          ? META_WINDOW
          : Math.min(result.index + 1, Math.max(0, state.windows.length - 1)),
        // Внешний чат ведёт автор: после любого набора мы не «в работе», а ждём
        // его вставки. После последнего набора — ждём метаданные.
        status: state.channel === 'external' ? 'paused' : finished ? 'paused' : 'running',
        note: null,
      };
    }),

  setResults: results => set({ results: [...results].sort((a, b) => a.index - b.index) }),

  setMeta: meta => set({ meta }),

  setCreated: created => {
    // Книга записана — черновик больше не нужен: он занимал бы квоту вторым
    // экземпляром текста и предлагал «продолжить» уже законченную работу.
    clearDraft();
    set({ created, step: 'done', status: 'idle', note: null });
  },

  patchMeta: patch =>
    set(state => ({ meta: state.meta ? { ...state.meta, ...patch } : state.meta })),

  setStyleHints: styleHints => set({ styleHints }),

  patchStyleHints: patch =>
    set(state => ({
      styleHints: state.styleHints ? { ...state.styleHints, ...patch } : state.styleHints,
    })),

  setSummaries: summaries =>
    set(state => ({
      results: state.results.map(result => ({
        ...result,
        summaries: result.summaries.map(summary => {
          const edited = summaries.find(item => item.number === summary.number);
          return edited ? { ...summary, summary: edited.summary } : summary;
        }),
      })),
    })),
}));

/** Сброс мастера без закрытия: «Начать заново» из шага «Готово» и из входа. */
export function resetBookImportDraft(): void {
  const store = useBookImportStore.getState();
  clearDraft();
  useBookImportStore.setState({ ...INITIAL, open: store.open });
}

/**
 * Автосохранение подпиской вне React: пишем не на каждый символ, а на
 * осмысленные изменения — шаг, разметка, наборы, результаты, метаданные, стиль.
 * Черновик ответа уходит на диск при закрытии и при любом из этих изменений:
 * набираемый текст сам по себе работу не определяет.
 */
useBookImportStore.subscribe((state, previous) => {
  if (!state.open || !state.manuscript || state.step === 'done') return;
  const meaningful =
    state.step !== previous.step ||
    state.markup !== previous.markup ||
    state.manuscript !== previous.manuscript ||
    state.windows !== previous.windows ||
    state.results !== previous.results ||
    state.issueDecisions !== previous.issueDecisions ||
    state.meta !== previous.meta ||
    state.styleHints !== previous.styleHints ||
    state.activeWindow !== previous.activeWindow ||
    state.channel !== previous.channel ||
    state.mode !== previous.mode ||
    state.rightsConfirmed !== previous.rightsConfirmed;
  if (meaningful) saveDraft(toDraftInput(state));
});
