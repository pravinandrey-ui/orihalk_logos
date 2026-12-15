import { create } from 'zustand';
import {
  Book,
  BookGenerationConfig,
  BookKind,
  BookMetadata,
  BookStyleConfig,
  Chapter,
  ChapterEpigraph,
  StoryGroup,
  TargetAudience,
  VersionSnapshot,
} from '../types/book';
import type { BookTerm, BookTermKind } from '../types/glossary';
import { Character, Location, Item, PlotLine, isPlotLineClosedStatus } from '../types/entities';
import { ChapterRunInfo, ChapterStageRun } from '../types/analysis';
import { resolveChapterWordRange } from '../utils/chapterVolume';
import { resolveBookPipeline } from '../utils/pipelineResolve';
import { buildStyleFingerprint } from '../utils/styleFingerprint';
import { FinaleConfig, FinalePlanResult } from '../types/finale';
import type { BookCover } from '../types/cover';
import { CreativeBrief } from '../types/creativeBrief';
import type { ScenePlan } from '../types/scenePlan';
import type { BookAct } from '../types/plotLine';
import { rebaseReviewComments } from '../utils/reviewComments';
import { commentsFromCritique } from '../utils/reviewCommentsFromCritique';
import { tryParseCritique } from '../utils/revisionBrief';
import type { ReviewComment, ReviewCommentStatus } from '../types/reviewComment';
import { BriefSeed } from '../utils/briefSeed';
import { applyBriefSeedToBook } from '../utils/briefSeedApply';
import { ExtractedEntityDiff } from '../types/agent';
import type { RejectedDiffRecord } from '../types/revision';
import { BookSummaries } from '../types/summary';
import { ContinuationOptions, buildContinuationSeed } from '../utils/bookSummary';
import { seedSeriesArcs } from '../utils/seriesArcPlan';
import { buildSeriesVolumes, volumePipeline, withSeriesMembership, type SeriesPlan, type SeriesVolumeOptions } from '../utils/bookSeries';
import { Pipeline } from '../types/pipeline';
import {
  deleteBookFromStorage,
  getBookAssembleIssues,
  getBookById,
  getBookList,
  getStorageStatus,
  readBookById,
  refreshStorageStatus,
  saveBookToStorage,
  subscribeStoragePersistErrors,
  subscribeStorageStatus,
  StorageStatus,
} from '../utils/storage';
import {
  clearPersistError,
  flushStorage as flushPersistence,
} from '../utils/storage/index';
import { invalidateContextCache } from '../utils/contextBuilder';
import { normalizeBookTitle } from '../utils/bookTitle';
import {
  importPresetName,
  renameImportPreset,
} from '../utils/bookImport/libraryRegistration';
import { renameProfileAuthor } from '../components/style/styleOperators';
import { showInfo } from '../utils/toast';
import { normalizeChapterTitle } from '../utils/chapterTitle';
import { isDefaultChapterTitle, pickChapterTitle } from '../utils/chapterAutoTitle';
import { materializeSnapshot } from '../utils/chapterHistory';
import { mergePlanBlock } from '../utils/chapterPlan';
import { normalizeResolutionSummary } from '../utils/entityFields';
import { EntityApplySnapshot } from '../utils/entityDiffMerge';
import { applyFinalePlanToChapters } from '../utils/finalePlanChapters';
import { normalizeMetaText } from '../utils/proseCleaner';
import { normalizeIdeas, reconcileIdeasInWork } from '../utils/chapterIdeas';
import { createStageMarkActions, type StageMarkActions } from './bookStageMarks';
import { applyContentUpdate } from './chapterContentUpdate';
import { applyStyleFeedbackUpdate, type StyleFeedbackUpdater } from './chapterStyleFeedback';
import { createProvenanceActions, type ProvenanceActions } from './chapterProvenance';
import { createWizardDraftActions, type WizardDraftActions } from './wizardDraftActions';
import {
  createBookContinuationActions,
  type BookContinuationActions,
} from './bookContinuation';
import { createChapterHistoryActions, type ChapterHistoryActions } from './chapterHistoryActions';
import { createCopyActions, type CopyActions } from './bookCopyActions';
import { normalizeLoadedBook, stampBookSchema } from '../data/bookSchema';
import { normalizePromptSetId, type PromptSetId } from '../agents/prompts/sets/types';
import { generateId } from '../utils/ids';
import { prepareBookFromJson } from '../utils/bookJsonTransfer';
import { buildImportedBook, describeImportedBook } from '../utils/bookImport/apply';
import type { ImportedBookPayload, ImportedBookResult } from '../types/bookImport';
import type { HumanizationLevel } from '../utils/humanizationLevel';
import { normalizeBookKind, resolvePromptSetId } from '../data/workTypes';
import { createEntityActions } from './bookEntityActions';
import { createTermActions } from './bookTermActions';
import {
  ChapterAnalysisPayloadPatch,
  mergeChapterAnalysisPayload,
} from '../utils/chapterAnalysisPayload';
import {
  StoryOutlineInput,
  addChapterToBook,
  addStoryToBook,
  applyCollectionOutlineToBook,
  deleteChapterKeepingStories,
  deleteStoryFromBook,
  reorderChaptersKeepingStories,
  updateCollectionFrameInBook,
  updateStoryInBook,
} from './bookStoryActions';
import { targetStoryId } from '../utils/storyStructure';
import {
  addVariantToBook,
  removeBranchFromBook,
  setChapterPov as setChapterPovInBook,
  setChapterPredecessors as setChapterPredecessorsInBook,
} from '../utils/narrativeGraph';

export interface BookState
  extends
    StageMarkActions,
    ProvenanceActions,
    WizardDraftActions,
    ChapterHistoryActions,
    CopyActions,
    BookContinuationActions {
  currentBook: Book | null;
  bookList: BookMetadata[];
  activeChapterId: string | null;
  /**
   * Книга-черновик мастера текущей сессии. Один черновик на сессию: id живёт в
   * сторе, поэтому повторное автосохранение (в том числе после перемонтирования
   * шага мастера) обновляет ту же книгу, а не создаёт «Без названия».
   */
  wizardDraftBookId: string | null;
  storageStatus: StorageStatus;
  lastQuotaError: string | null;
  /**
   * Последняя ошибка **отложенной** записи, не связанная с квотой (недоступный
   * диск, приватный режим, отозванное разрешение). Без неё такая ошибка была
   * видна только в консоли, а пользователь считал, что текст сохранён.
   */
  lastStorageError: string | null;
  /**
   * Снимок Библии перед последним применением изменений мира; `null` — отменять
   * нечего (или книга успела смениться).
   */
  lastEntityApply: EntityApplySnapshot | null;

  // Actions: Books
  refreshBookList: () => void;
  createNewBook: (
    title: string,
    genre: string,
    synopsis: string,
    styleConfig?: BookStyleConfig,
    generationConfig?: BookGenerationConfig,
    creativeBrief?: CreativeBrief,
    targetAudience?: TargetAudience,
    kind?: BookKind
  ) => Book;
  /**
   * Открыть книгу. Асинхронно: документ читается через слой хранения (сейчас —
   * из in-memory кэша, в exe-сборке — из файловой системы), поэтому вызывающий
   * код дожидается завершения перед переходом в рабочую зону.
   */
  selectBook: (id: string) => Promise<boolean>;
  /**
   * Записать жанр книги. `genre` — производное поле от выбранных жанров стиля,
   * и оно пишется **как есть**: пустая строка снимает жанр (сняли последний
   * жанр в Библии — жанр книги исчез). Прежний `updateBookMetadata` держал
   * фолбэк «пусто → прежний жанр», из-за которого очистка была невозможна.
   */
  setBookGenre: (genre: string) => void;
  /**
   * Интенсивность гуманизации для книги (`undefined` — как в настройках).
   * Поле читают промпты при сборке, поэтому кэш контекста сбрасывается.
   */
  setHumanizationLevel: (level: HumanizationLevel | undefined) => void;
  /**
   * Переименовать книгу — единственный путь записи `Book.title`.
   *
   * Адрес — `bookId`, а не «открытая книга»: вход в правку живёт в карточке
   * списка «Книги» (`components/projects/CardTitleEditor.tsx`), а карточка
   * описывает любую книгу. `Book.id` не меняется: папка OPFS, RAG-снимок,
   * журнал версий главы и вложения адресованы id, поэтому переезжает только
   * название. Черновик мастера не переименовывается (название пишет мастер),
   * пустое — отказ. `true` — название записано или уже такое же, `false` — не
   * записано: карточка говорит причину словами, а не красной рамкой.
   */
  renameBook: (bookId: string, rawTitle: string) => boolean;
  updateBookStyle: (styleConfig: BookStyleConfig) => void;
  /**
   * Обложка книги: единственный путь записи `book.cover`.
   *
   * В шапку едут только id вложения и строки текста — байты живут в `assets`,
   * иначе каждое автосохранение текста тащило бы сотни килобайт картинки.
   * `undefined` убирает обложку.
   */
  setBookCover: (cover: BookCover | undefined) => void;
  /**
   * Обложка **любой** книги по id: команда `open-cover` приходит с карточки в
   * «Проектах», и правка не должна ждать переключения открытой книги. Запись —
   * тот же путь (`patchStoredBook`), адресов у него два, а не два писателя.
   */
  setBookCoverFor: (bookId: string, cover: BookCover | undefined) => void;
  updateGenerationConfig: (config: BookGenerationConfig) => void;
  /** Мягкий бюджет книги: отдельное поле, не переписывает шаги и паузы. */
  setBookTokenBudget: (tokens: number | undefined) => void;
  /**
   * Записать текст нескольких глав одним сохранением (замена по книге).
   * Срез истории — на каждую главу, запись в хранилище — одна.
   */
  replaceChapterContents: (
    entries: Array<{
      chapterId: string;
      content: string;
      snapshotDesc?: string;
      saveSnapshot?: boolean;
    }>
  ) => void;
  /** Слить патч в настройку финала книги (тип финала, допуск крючков, авто-контроль). */
  updateFinaleConfig: (patch: Partial<FinaleConfig>) => void;
  /**
   * Применить план завершения: обновляет заголовки/планы глав, добавляет новые
   * (и сокращает лишние без текста по подтверждению) и сохраняет план в
   * `finaleConfig.lastPlan`. Библия при этом не меняется: план закрытия — не
   * факт, главу закрытия и «как закрыта» фиксирует Хранитель мира по тексту.
   */
  applyFinalePlan: (
    plan: FinalePlanResult,
    opts?: { applyChapterChanges?: boolean; targetChapterCount?: number }
  ) => void;
  /**
   * Оставить линии крючками на продолжение (действие аудита финала): статус
   * `abandoned` и причина в `resolutionSummary`. Глава закрытия не пишется —
   * развязки в тексте не было.
   */
  markPlotLinesAsHook: (names: string[], reason?: string) => void;
  /** Назначить книге пайплайн-переопределение (undefined — вернуться к глобальному пресету). */
  setBookPipeline: (pipeline: Pipeline | undefined) => void;
  /**
   * Набор промптов книги: единственный путь записи `promptSetId` (мастер при
   * создании и строка «Набор этой книги» в «Деталях»). `null` — вернуться к
   * базовому набору (поле снимается, чтобы книга не хранила выбор «по
   * умолчанию»).
   */
  setBookPromptSet: (setId: PromptSetId | null) => void;
  /** Сохранить/обновить или снять бриф замысла (`undefined` убирает бриф). */
  setCreativeBrief: (brief: CreativeBrief | undefined) => void;
  /** Скрыть/вернуть бриф замысла в текущей книге (крестик на баннере и карточке). */
  setCreativeBriefDismissed: (dismissed: boolean) => void;
  /**
   * Сохранить саммари произведения в книгу. Саммари — отдельный слой и в контекст
   * книги не подмешивается, поэтому кэш контекста не сбрасывается. Принимает id:
   * диалог саммари работает и с закрытой книгой из менеджера проектов.
   */
  saveBookSummaries: (bookId: string, summaries: BookSummaries) => void;
  /** Отметить книгу завершённой — гейт для запуска продолжения цикла. */
  markBookCompleted: (bookId: string) => void;
  /** Снять отметку завершённости. */
  clearBookCompleted: (bookId: string) => void;
  /**
   * Создать книгу-продолжение цикла: жанр и стиль копируются у источника,
   * синопсис заполняется саммари, провенанс выставляется в
   * `seriesId`/`continuedFrom`.
   */
  createContinuationBook: (source: Book, options?: ContinuationOptions) => Book | null;
  /**
   * Превратить книгу в серию: источник привязывается к `seriesId`, рядом
   * создаются тома с планами, общей Библией, стилем и каноном. Фокус не
   * переключается — серия создаётся «на потом», как копия книги.
   */
  createSeriesFromBook: (source: Book, plan: SeriesPlan, options?: SeriesVolumeOptions) => Book[];
  /** Отметить Библию как актуальную (после обновления сущностей). */
  touchBibleUpdatedAt: () => void;
  /** Отметить, что описания Библии сжаты на главе `chapterNumber`. */
  markBibleCompacted: (chapterNumber: number) => void;
  /** Заменяет главы книги готовой структурой (из «Архитектора книги»). */
  applyBookOutline: (
    outline: Array<{ title: string; plan: string; scenePlan?: ScenePlan }>,
    acts?: BookAct[]
  ) => void;

  // Actions: Структура сборника (рассказы как группы глав)
  /** Структура сборника от «Архитектора книги»: рассказы, темы и планы глав. */
  applyCollectionOutline: (outline: StoryOutlineInput[]) => void;
  /** Новый рассказ с одной главой-заготовкой в конце сборника. */
  addStory: (input?: { title?: string; theme?: string }) => StoryGroup | null;
  /** Правка названия/темы рассказа. */
  updateStory: (storyId: string, patch: { title?: string; theme?: string }) => void;
  /** Удалить рассказ вместе с главами (последний рассказ удалить нельзя). */
  deleteStory: (storyId: string) => void;
  /** Общая рамка сборника: тема и атмосфера. */
  updateCollectionFrame: (canon: string) => void;
  /**
   * Применяет структуру из брифа замысла: болванки глав (без текста) заменяются
   * главами сида, главы с текстом сохраняются; сюжетные линии, персонажи и
   * локации сливаются по имени (без дублей). Одна запись в хранилище.
   */
  applyBriefSeed: (
    seed: BriefSeed,
    opts?: { llmRefined?: boolean; chapters?: boolean }
  ) => void;
  deleteBook: (id: string) => void;
  importBookFromJson: (jsonStr: string) => { success: boolean; error?: string; book?: Book };
  /**
   * Единственная запись импортированной сторонней книги: главы + Библия из
   * диффов + провенанс импорта. Новая книга становится текущей.
   */
  applyImportedBook: (
    payload: ImportedBookPayload
  ) => { success: boolean; error?: string; result?: ImportedBookResult };
  clearQuotaError: () => void;
  clearStorageError: () => void;

  // Actions: Chapters
  setActiveChapter: (chapterId: string) => void;
  addChapter: (title?: string) => Chapter | null;
  updateChapterPlan: (
    chapterId: string,
    plan: string,
    /** Карточка сцены тем же сохранением; `null` снимает поле. */
    scenePlan?: ScenePlan | null
  ) => void;
  /** Статус якорного комментария: открыт / принят / игнорирован. */
  setReviewCommentStatus: (
    chapterId: string,
    commentId: string,
    status: ReviewCommentStatus
  ) => void;
  /** Добавить комментарий к главе (якорь ставит вызывающий). */
  addReviewComment: (chapterId: string, comment: ReviewComment) => void;
  /** Удалить комментарий насовсем (редактор списка). */
  removeReviewComment: (chapterId: string, commentId: string) => void;
  /** Ручной режим сущности в контексте: закрепить, исключить или вернуть авто. */
  setEntityContextMode: (entityId: string, mode: 'auto' | 'pinned' | 'excluded') => void;
  /**
   * Переносит блок в план главы через `mergePlanBlock`, читая свежее состояние
   * стора: блок того же типа сливается с существующим (дедуп пунктов), а не
   * дублируется. Единая точка переноса идей/ориентиров — исключает
   * stale-closure и вторую запись плана.
   */
  appendChapterPlan: (chapterId: string, block: string) => void;
  /**
   * Запись текста главы — единственный путь записи прозы.
   *
   * `suggestedTitle` — название из мета-блока модели. Применяется **только**
   * если текущее название главы — заглушка («Глава 4»): так незапланированная
   * глава получает осмысленное имя, а авторское название не перезаписывается.
   */
  /**
   * Вариант от главы-источника: альтернативное продолжение в новой ветке.
   * Чистая операция — `utils/narrativeGraph.addVariantToBook`, стор только
   * пишет (единственный писатель книги).
   */
  /**
   * Ответвить вариант от главы. Возвращает id новой главы: диалог графа сразу
   * открывает её, а не оставляет автора гадать, где она появилась.
   */
  addChapterVariant: (chapterId: string, title?: string) => string | null;
  /** Точка зрения главы; `null` — третье лицо (поле снимается). */
  setChapterPov: (chapterId: string, pov: string | null) => void;
  /** Явные предки главы: слияние веток в графе повествования. */
  setChapterPredecessors: (chapterId: string, ids: string[]) => void;
  /**
   * Эпиграф главы: `null` снимает его. Пишется в `Chapter.epigraph`, а не в
   * начало текста — иначе подсчёт слов, промпты и выгрузка вырезали бы эпиграф
   * из тела на каждом шаге.
   */
  setChapterEpigraph: (chapterId: string, epigraph: ChapterEpigraph | null) => void;
  /** Словарь терминов книги целиком (нормализуется в `data/bookSchema.ts`). */
  setBookTerms: (terms: BookTerm[]) => void;
  addTerm: (input: { term: string; definition: string; kind?: BookTermKind }) => void;
  patchTerm: (id: string, patch: Partial<Omit<BookTerm, 'id'>>) => void;
  removeTerm: (id: string) => void;
  /** Отметка «термин расшифрован сноской в главе N» (после действия автора). */
  markTermExplained: (id: string, chapterNumber: number) => void;
  /** Удалить ветку целиком: её главы и запись о ветке. */
  removeBranch: (branchId: string) => void;
  updateChapterContent: (
    chapterId: string,
    content: string,
    saveSnapshot?: boolean,
    snapshotDesc?: string,
    summary?: string,
    continuationSuggestions?: string[],
    suggestedTitle?: string,
    /** Источник среза: ручная правка, ответ агента или откат. */
    snapshotSource?: VersionSnapshot['source']
  ) => void;
  /**
   * Паспорт главы из служебного агента «chapterMeta»: итог и идеи продолжения.
   * `suggestedTitle` применяется по тому же правилу, что в `updateChapterContent`:
   * только к главе с названием-заглушкой, авторское название не перезаписывается.
   */
  updateChapterSummaryAndSuggestions: (
    chapterId: string,
    summary?: string,
    continuationSuggestions?: string[],
    suggestedTitle?: string
  ) => void;
  /**
   * Слить ответы analysis-агентов в `Chapter.analysisPayload`: после
   * перезагрузки ревизия и палитра видят те же замечания без нового вызова.
   *
   * Патч сливается с уже сохранёнными полями, текстовые поля обрезаются по
   * лимиту, `updatedAt` ставится здесь же (`utils/chapterAnalysisPayload`).
   */
  setChapterAnalysisPayload: (chapterId: string, patch: ChapterAnalysisPayloadPatch) => void;
  /**
   * Записать идеи главы, взятые в работу следующим планом (`Chapter.ideasInWork`).
   * Пустой массив снимает выбор. Нормализация — `utils/chapterIdeas`.
   */
  recordIdeasInWork: (chapterId: string, ideas: string[]) => void;
  /**
   * Своя идея автора для плана следующей главы (`Chapter.authorIdeas`).
   *
   * Отдельный мутатор, а не дописывание в `continuationSuggestions`: паспорт
   * главы перезаписывает подсказки модели целиком, и авторская идея исчезала бы
   * после каждого его обновления. Нормализация — та же (`normalizeIdeas`),
   * повторная идея книгу не переписывает.
   */
  addAuthorIdea: (chapterId: string, text: string) => void;
  /** Убрать свою идею; последняя убирает поле целиком (как `ideasInWork`). */
  removeAuthorIdea: (chapterId: string, text: string) => void;
  revertChapterVersion: (chapterId: string, snapshotId: string) => void;
  deleteChapter: (chapterId: string) => void;
  /** Изменяет порядок глав (drag-and-drop в дереве глав). */
  reorderChapters: (fromIndex: number, toIndex: number) => void;
  updateChapterTitle: (
    chapterId: string,
    title: string,
    options?: { source?: 'author' | 'ai' }
  ) => void;

  // Actions: Провенанс прогона и оценки (раздел «Аналитика»)
  /**
   * Записать этап прогона в `pendingRun` главы. Вызывается после успешного
   * результата этапа; текст меняет только `updateChapterContent`.
   *
   * `options.textUpdatedAt` — версия текста на старте прогона. Нужна там, где
   * результат применяется позже ответа модели (предложение редактуры): база
   * `pendingRun` обязана остаться версией старта, иначе промоушен в `run`
   * припишет прогон к тексту, из которого он не стартовал.
   */
  recordStageRun: (
    chapterId: string,
    entry: ChapterStageRun,
    options?: { textUpdatedAt?: number }
  ) => void;

  /**
   * Правка меток стиля главы: единственный путь записи `Chapter.styleFeedback`.
   *
   * `updater` получает нормализованный набор и возвращает новый; правило
   * записи (обрезка, дедуп, лимиты, снятие `promotedAt` при правке текста) —
   * в `stores/chapterStyleFeedback.ts`, стор только сохраняет книгу.
   */
  updateChapterStyleFeedback: (chapterId: string, updater: StyleFeedbackUpdater) => void;

  // Actions: Entities (Book Bible)
  addCharacter: (character: Omit<Character, 'id'>) => Character;
  updateCharacter: (character: Character) => void;
  addLocation: (location: Omit<Location, 'id'>) => Location;
  updateLocation: (location: Location) => void;
  addItem: (item: Omit<Item, 'id'>) => Item;
  updateItem: (item: Item) => void;
  addPlotLine: (plotLine: Omit<PlotLine, 'id'>) => PlotLine;
  updatePlotLine: (plotLine: PlotLine) => void;
  deleteEntityCascade: (
    entityType: 'characters' | 'locations' | 'items' | 'plotLines',
    entityId: string
  ) => void;

  // Actions: Apply Entity Extractor Diff
  /**
   * Применяет изменения мира из диалога «Хранителя мира». Помимо самих сущностей
   * проставляет провенанс (`lastUpdatedByChapter`) и продвигает маркер книги
   * `bibleActualizedThroughChapter`/`bibleActualizedChapterIds` до текущей главы.
   *
   * `actualize: false` — дифф получен, но проверка цитат отбросила все записи:
   * маркер не двигается, глава остаётся в очереди актуализации.
   */
  applyEntityDiff: (
    chapterId: string,
    diff: ExtractedEntityDiff,
    options?: { actualize?: boolean }
  ) => void;
  /** Сохранить/очистить записи «Мира», отброшенные проверкой цитат. */
  setChapterWorldRejected: (chapterId: string, rejected: RejectedDiffRecord[]) => void;
  /**
   * Отменить последнее применение изменений мира: возвращает снимок `entities`,
   * лог главы и маркеры Библии. `false` — отменять нечего.
   */
  undoLastEntityApply: () => boolean;

  // Actions: «Причины»
  /**
   * Игнор причины: ключ (`issueKey`) живёт в книге, поэтому переживает
   * перезагрузку и едет в бэкап. Игнорированная причина не считается в бейдже
   * рабочей зоны и не всплывает в уведомлении, но остаётся в диалоге «Причины» —
   * там её показывает переключатель «Показать игнорированные» с «Вернуть».
   */
  ignoreIssue: (key: string) => void;
  ignoreIssues: (keys: string[]) => void;
  restoreIssue: (key: string) => void;
  restoreAllIgnored: () => void;

  // Actions: Entity updates addressed by book
  /**
   * Правка сущности **адресованно**: фоновые операции (сжатие описаний, разбор
   * импорта) идут, пока автор может сменить книгу. Мутатор, привязанный к
   * `currentBook`, увёл бы результат в другую книгу — здесь адрес явный.
   */
  addEntityFor: (
    bookId: string,
    kind: 'characters' | 'locations' | 'items',
    entity: Character | Location | Item
  ) => void;
  deleteEntityFor: (bookId: string, kind: 'characters' | 'locations' | 'items', entityId: string) => void;
  updateCharacterFor: (bookId: string, character: Character) => void;
  updateLocationFor: (bookId: string, location: Location) => void;
  updateItemFor: (bookId: string, item: Item) => void;
  updatePlotLineFor: (bookId: string, plotLine: PlotLine) => void;
}

/**
 * Патч документа книги по id: правит сохранённую книгу и, если она открыта,
 * синхронизирует «живой» стор. Нужен действиям, которые вызываются из менеджера
 * проектов и работают не только с текущей книгой (саммари, завершённость).
 */
function patchStoredBook(id: string, patch: Partial<Book>): Book | null {
  const state = useBookStore.getState();
  const base = state.currentBook?.id === id ? state.currentBook : getBookById(id);
  if (!base) return null;

  const updated: Book = { ...base, ...patch, updatedAt: Date.now() };
  saveBookToStorage(updated);

  useBookStore.setState({
    ...(state.currentBook?.id === id ? { currentBook: updated } : {}),
    bookList: getBookList(),
  });
  return updated;
}

/** Сущности книги по id — база для адресованной правки (мимо `currentBook`). */
function storedEntities(bookId: string): Book['entities'] | null {
  const state = useBookStore.getState();
  const book = state.currentBook?.id === bookId ? state.currentBook : getBookById(bookId);
  return book ? book.entities : null;
}

/** Замена одной сущности в адресованной книге (фон не зависит от `currentBook`). */
/** Добавить сущность в конкретную книгу серии, не открывая её. */
function addEntityToBook(
  bookId: string,
  kind: 'characters' | 'locations' | 'items',
  entity: Character | Location | Item
): void {
  const entities = storedEntities(bookId);
  if (!entities) return;
  const list = [...(entities[kind] as Array<{ id: string }>), entity];
  invalidateContextCache(bookId);
  patchStoredBook(bookId, { entities: { ...entities, [kind]: list } as Book['entities'] });
}

/** Удалить сущность из конкретной книги серии. */
function deleteEntityFromBook(
  bookId: string,
  kind: 'characters' | 'locations' | 'items',
  entityId: string
): void {
  const entities = storedEntities(bookId);
  if (!entities) return;
  const list = (entities[kind] as Array<{ id: string }>).filter(item => item.id !== entityId);
  invalidateContextCache(bookId);
  patchStoredBook(bookId, { entities: { ...entities, [kind]: list } as Book['entities'] });
}

function replaceEntityFor(
  bookId: string,
  kind: 'characters' | 'locations' | 'items' | 'plotLines',
  entity: { id: string }
): void {
  const entities = storedEntities(bookId);
  if (!entities) return;
  const list = (entities[kind] as Array<{ id: string }>).map(item =>
    item.id === entity.id ? entity : item
  );
  // Адресованная правка (сжатие Библии, разбор импорта) меняет промпт, но идёт
  // мимо действий `updateCharacter`/`updateLocation` и их инвалидации. Без этого
  // кэш отдал бы старый контекст — в том числе после сжатия описаний.
  invalidateContextCache(bookId);
  patchStoredBook(bookId, { entities: { ...entities, [kind]: list } as Book['entities'] });
}

/**
 * Согласовать «идеи в работу» с новым паспортом главы.
 *
 * `undefined` — подсказки не приходили, старый выбор не трогаем (сценарий
 * «идеи взяты в работу»). Если набор тот же — тоже не трогаем: перегенерация
 * паспорта с теми же идеями не должна сбрасывать выбор автора. Меняется набор —
 * из `ideasInWork` уходят идеи, которых больше нет среди подсказок модели и идей
 * автора; пустой остаток снимает поле целиком.
 */
function withReconciledIdeas(
  ch: Chapter,
  nextSuggestions: string[] | undefined,
  previousSuggestions: string[] | undefined
): Chapter {
  if (nextSuggestions === undefined) return ch;
  const before = normalizeIdeas(previousSuggestions);
  const unchanged =
    before.length === nextSuggestions.length &&
    before.every((idea, index) => idea === nextSuggestions[index]);
  if (unchanged) return ch;

  const kept = reconcileIdeasInWork(ch, nextSuggestions);
  if (kept.length === 0) {
    if (!ch.ideasInWork) return ch;
    const { ideasInWork: _cleared, ...rest } = ch;
    return rest;
  }
  if (normalizeIdeas(ch.ideasInWork).join('\u0001') === kept.join('\u0001')) return ch;
  return { ...ch, ideasInWork: kept };
}

export const useBookStore = create<BookState>((set, get) => ({
  currentBook: null,
  bookList: getBookList(),
  activeChapterId: null,
  wizardDraftBookId: null,
  // Статус берётся из кэша статуса (O(1)); считается он на boot и по запросу —
  // а не на каждую мутацию, иначе квота пересчитывалась бы на каждый символ текста.
  storageStatus: getStorageStatus(),
  lastQuotaError: null,
  lastStorageError: null,
  lastEntityApply: null,

  clearQuotaError: () => {
    // Баннер и индикатор главы читают один и тот же факт: снятие ошибки только
    // в сторе оставляло бы «Не сохранено» после того, как автор её закрыл.
    clearPersistError();
    set({ lastQuotaError: null });
  },
  clearStorageError: () => set({ lastStorageError: null }),

  // Игнор причин: множество ключей в книге. Пустые срабатывания не пишут книгу —
  // иначе каждое открытие диалога давало бы запись в хранилище.
  ignoreIssue: key => get().ignoreIssues([key]),

  ignoreIssues: keys => {
    const book = get().currentBook;
    if (!book) return;
    const current = book.ignoredIssueKeys ?? [];
    const merged = Array.from(new Set([...current, ...keys.filter(Boolean)]));
    if (merged.length === current.length) return;
    patchStoredBook(book.id, { ignoredIssueKeys: merged });
  },

  restoreIssue: key => {
    const book = get().currentBook;
    const current = book?.ignoredIssueKeys ?? [];
    if (!book || !current.includes(key)) return;
    patchStoredBook(book.id, { ignoredIssueKeys: current.filter(item => item !== key) });
  },

  restoreAllIgnored: () => {
    const book = get().currentBook;
    if (!book || (book.ignoredIssueKeys?.length ?? 0) === 0) return;
    patchStoredBook(book.id, { ignoredIssueKeys: [] });
  },

  addEntityFor: (bookId, kind, entity) => addEntityToBook(bookId, kind, entity),
  deleteEntityFor: (bookId, kind, entityId) => deleteEntityFromBook(bookId, kind, entityId),
  updateCharacterFor: (bookId, character) => replaceEntityFor(bookId, 'characters', character),
  updateLocationFor: (bookId, location) => replaceEntityFor(bookId, 'locations', location),
  updateItemFor: (bookId, item) => replaceEntityFor(bookId, 'items', item),
  updatePlotLineFor: (bookId, plotLine) => replaceEntityFor(bookId, 'plotLines', plotLine),

  refreshBookList: () => {
    set({ bookList: getBookList() });
    void refreshStorageStatus();
  },

  createNewBook: (
    title,
    genre,
    synopsis,
    styleConfig,
    generationConfig,
    creativeBrief,
    targetAudience,
    kind
  ) => {
    // Штамп схемы — на создании: книга сразу записана тем форматом, который
    // приложение понимает, и при чтении ничего преобразовывать не нужно.
    const newBook: Book = stampBookSchema({
      id: generateId(),
      title: title.trim() || 'Новая книга',
      genre: genre.trim() || 'Художественная проза',
      synopsis: synopsis.trim(),
      kind: normalizeBookKind(kind),
      ...(styleConfig ? { styleConfig } : {}),
      ...(generationConfig ? { generationConfig } : {}),
      ...(creativeBrief ? { creativeBrief } : {}),
      ...(targetAudience ? { targetAudience } : {}),
      entities: {
        characters: [],
        locations: [],
        items: [],
        plotLines: [],
      },
      chapters: [
        {
          id: generateId(),
          number: 1,
          title: 'Глава 1: Пролог',
          plan: 'Вводная сцена: знакомство с героем и исходной ситуацией.',
          content: '',
          entitiesChanged: [],
          contentHistory: [],
          wordCount: 0,
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      bibleUpdatedAt: Date.now(),
    });

    const saveRes = saveBookToStorage(newBook);
    set({
      currentBook: newBook,
      activeChapterId: newBook.chapters[0].id,
      bookList: getBookList(),
      lastQuotaError: saveRes.isQuotaExceeded ? saveRes.error || null : null,
      // Снимок отмены принадлежит прежней книге — отменять его в новой нельзя.
      lastEntityApply: null,
    });
    return newBook;
  },

  selectBook: async id => {
    // Сброс очереди записи перед сменой книги: не тащим «грязные» документы дальше.
    await flushPersistence();
    const loaded = await readBookById(id);
    if (!loaded) {
      // Повреждённая запись не открывается (чтобы не перезаписать сырые
      // данные), но автор обязан узнать причину, а не гадать, почему клик молчит.
      const issues = getBookAssembleIssues(id);
      const detail = issues
        .map(issue => `${issue.store}/${issue.key}`)
        .filter(Boolean)
        .join(', ');
      set({
        lastStorageError: detail
          ? `Книга не открыта: повреждена запись (${detail}). Исходные данные сохранены — восстановите их из резервной копии.`
          : 'Книга не открыта: не удалось прочитать данные. Исходные данные не изменялись.',
      });
      return false;
    }
    // Схема v5 — базовая точка: при чтении только штамп и след в журнале, без
    // цепочки преобразований (молчаливая «починка» документа и была вторым путём записи).
    const book = normalizeLoadedBook(loaded);
    if (book !== loaded) saveBookToStorage(book);
    set({
      currentBook: book,
      activeChapterId: book.chapters[0]?.id || null,
      lastEntityApply: null,
    });
    return true;
  },

  renameBook: (bookId, rawTitle) => {
    // Адресованная запись, как у `setBookCoverFor`: вход в правку живёт в
    // карточке списка «Книги», а карточка описывает **любую** книгу, не только
    // открытую. База — `currentBook` при совпадении id, иначе книга из
    // синхронного кэша; открытость — не условие переименования.
    const state = get();
    const book = state.currentBook?.id === bookId ? state.currentBook : getBookById(bookId);
    // Название черновика пишет мастер: второй писатель того же поля дал бы
    // «переименовал — вернулось».
    if (!book || book.wizardDraft) return false;
    const title = normalizeBookTitle(rawTitle);
    if (!title) return false;
    // То же название — не запись и не тост: автор просто вышел из правки.
    if (title === book.title) return true;

    const oldPreset = importPresetName(book.title);
    const newPreset = importPresetName(title);
    // Запись Библиотеки переименовывает её владелец (`updatePreset`), имя автора
    // в книге — этот же путь записи. Связь «книга → манера» держится на имени,
    // поэтому половина переименования потеряла бы манеру книги.
    const renamed = renameImportPreset(book.title, title);
    const styleConfig = renamed
      ? renameProfileAuthor(book.styleConfig, oldPreset, newPreset)
      : undefined;
    patchStoredBook(bookId, { title, ...(styleConfig ? { styleConfig } : {}) });
    // Тост — только про следствие, которого в карточке не видно.
    if (renamed) showInfo(`«${oldPreset}» переименована в Библиотеке`);
    return true;
  },

  setBookGenre: genre => {
    const current = get().currentBook;
    if (!current) return;
    // Жанр читают промпты и контекст книги — кэш контекста сбрасывается.
    const updated: Book = {
      ...current,
      genre: genre.trim(),
      updatedAt: Date.now(),
    };
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  setHumanizationLevel: level => {
    const current = get().currentBook;
    if (!current) return;
    const updated: Book = {
      ...current,
      humanizationLevel: level,
      updatedAt: Date.now(),
    };
    // Уровень меняет system-промпты, собранные для этой книги: кэш контекста
    // держал бы старый префикс.
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  setBookCover: cover => {
    const current = get().currentBook;
    if (!current) return;
    // Контекст книги от обложки не зависит — кэш не сбрасываем: обложку меняют
    // пачкой (текст, оформление), и каждый такой шаг не должен перечитывать мир.
    patchStoredBook(current.id, { cover });
  },

  setBookCoverFor: (bookId, cover) => {
    patchStoredBook(bookId, { cover });
  },

  deleteBook: id => {
    deleteBookFromStorage(id);
    const remaining = getBookList();
    const current = get().currentBook;
    if (current?.id === id) {
      const nextBook = remaining[0] ? getBookById(remaining[0].id) : null;
      set({
        currentBook: nextBook,
        activeChapterId: nextBook?.chapters[0]?.id || null,
        bookList: remaining,
      });
    } else {
      set({
        bookList: remaining,
      });
    }
  },

  importBookFromJson: jsonStr => {
    const prepared = prepareBookFromJson(jsonStr, id => !!getBookById(id));
    if (!prepared.ok) return { success: false, error: prepared.error };

    const res = saveBookToStorage(prepared.book);
    if (!res.success) {
      return { success: false, error: res.error };
    }
    set({
      currentBook: prepared.book,
      activeChapterId: prepared.book.chapters[0]?.id || null,
      bookList: getBookList(),
    });
    return { success: true, book: prepared.book };
  },

  applyImportedBook: payload => {
    const book = buildImportedBook(payload);
    const res = saveBookToStorage(book);
    if (!res.success) return { success: false, error: res.error };
    set({
      currentBook: book,
      activeChapterId: book.chapters[0]?.id || null,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
    return { success: true, result: { bookId: book.id, summary: describeImportedBook(book) } };
  },

  // Chapters
  setActiveChapter: chapterId => {
    set({ activeChapterId: chapterId });
  },

  addChapter: title => {
    const current = get().currentBook;
    if (!current) return null;

    // У сборника новая глава продолжает рассказ активной главы: глава не может
    // появиться «между» рассказами (границы рассказа — смежные главы).
    const storyId = targetStoryId(current, get().activeChapterId) ?? undefined;
    const updated = addChapterToBook(current, title, storyId);
    const newChapter = updated.chapters[updated.chapters.length - 1];

    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: newChapter.id,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
    return newChapter;
  },

  updateChapterPlan: (chapterId, plan, scenePlan) => {
    const current = get().currentBook;
    if (!current) return;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      if (scenePlan === undefined) return { ...ch, plan };
      if (scenePlan === null) {
        const { scenePlan: _drop, ...rest } = ch;
        return { ...rest, plan } as Chapter;
      }
      return { ...ch, plan, scenePlan };
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  addReviewComment: (chapterId, comment) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch =>
      ch.id === chapterId
        ? { ...ch, reviewComments: [...(ch.reviewComments ?? []), comment] }
        : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  setReviewCommentStatus: (chapterId, commentId, status) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch =>
      ch.id === chapterId && ch.reviewComments?.length
        ? {
            ...ch,
            reviewComments: ch.reviewComments.map(comment =>
              comment.id === commentId ? { ...comment, status } : comment
            ),
          }
        : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  removeReviewComment: (chapterId, commentId) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId || !ch.reviewComments?.length) return ch;
      const reviewComments = ch.reviewComments.filter(comment => comment.id !== commentId);
      if (reviewComments.length > 0) return { ...ch, reviewComments };
      const { reviewComments: _drop, ...rest } = ch;
      return rest as Chapter;
    });
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  setEntityContextMode: (entityId, mode) => {
    const current = get().currentBook;
    if (!current) return;
    const pinned = new Set(current.contextOverrides?.pinned ?? []);
    const excluded = new Set(current.contextOverrides?.excluded ?? []);
    pinned.delete(entityId);
    excluded.delete(entityId);
    if (mode === 'pinned') pinned.add(entityId);
    if (mode === 'excluded') excluded.add(entityId);
    const overrides =
      pinned.size > 0 || excluded.size > 0
        ? {
            ...(pinned.size > 0 ? { pinned: [...pinned] } : {}),
            ...(excluded.size > 0 ? { excluded: [...excluded] } : {}),
          }
        : undefined;
    const updated: Book = { ...current, updatedAt: Date.now() };
    if (overrides) updated.contextOverrides = overrides;
    else delete updated.contextOverrides;
    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({ currentBook: updated, bookList: getBookList() });
  },

  appendChapterPlan: (chapterId, block) => {
    const current = get().currentBook;
    if (!current) return;

    const incoming = (block || '').trim();
    if (!incoming) return;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      // Слияние, а не дописывание: повторный перенос тех же идей не плодит
      // второй такой же блок, а свободный текст плана остаётся нетронутым.
      return { ...ch, plan: mergePlanBlock(ch.plan || '', incoming) };
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  addChapterVariant: (chapterId, title) => {
    const current = get().currentBook;
    if (!current) return null;
    const updated = addVariantToBook(current, chapterId, title);
    if (!updated) return null;
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
    const created = updated.chapters.find(
      chapter => !current.chapters.some(previous => previous.id === chapter.id)
    );
    return created?.id ?? null;
  },

  setChapterPov: (chapterId, pov) => {
    const current = get().currentBook;
    if (!current) return;
    const updated = setChapterPovInBook(current, chapterId, pov);
    if (updated === current) return;
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  setChapterPredecessors: (chapterId, ids) => {
    const current = get().currentBook;
    if (!current) return;
    const updated = setChapterPredecessorsInBook(current, chapterId, ids);
    if (updated === current) return;
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  removeBranch: branchId => {
    const current = get().currentBook;
    if (!current) return;
    const updated = removeBranchFromBook(current, branchId);
    // `null` — ветка была последней главой книги: удалять нечего.
    if (!updated) return;
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    const activeId = get().activeChapterId;
    set({
      // Активная глава могла уехать вместе с веткой — открываем первую.
      activeChapterId: updated.chapters.some(ch => ch.id === activeId)
        ? activeId
        : updated.chapters[0]?.id ?? null,
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  updateChapterContent: (
    chapterId,
    content,
    saveSnapshot = false,
    snapshotDesc,
    summary,
    continuationSuggestions,
    suggestedTitle,
    snapshotSource
  ) => {
    const current = get().currentBook;
    if (!current) return;

    // BUG-1: чистим ведущие `:`/`-`/`•`/нумерацию на границе записи — иначе
    // символы просачиваются в UI из любого источника (в т.ч. внешнего чата).
    const cleanSummary = summary !== undefined ? normalizeMetaText(summary) : undefined;
    const cleanSuggestions =
      continuationSuggestions !== undefined ? normalizeIdeas(continuationSuggestions) : undefined;

    // Один timestamp на всю запись: по нему же сверяется провенанс прогона.
    const stamp = Date.now();
    // Правило записи (версия текста, провенанс, срез истории, автоназвание) —
    // `stores/chapterContentUpdate.ts`: стор только нормализует и сохраняет.
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      const update = withReconciledIdeas(
        applyContentUpdate(ch, {
          content,
          stamp,
          saveSnapshot,
          snapshotDesc,
          summary: cleanSummary,
          continuationSuggestions: cleanSuggestions,
          suggestedTitle,
          snapshotSource,
        }),
        cleanSuggestions,
        ch.continuationSuggestions
      );
      // Якоря комментариев пересчитываются на каждой записи текста: правка выше
      // не должна уводить замечание, а исчезнувшая цитата — терять его.
      if (update.reviewComments?.length) {
        update.reviewComments = rebaseReviewComments(update.content, update.reviewComments);
      }
      return update;
    });

    const updated: Book = { ...current, chapters, updatedAt: stamp };
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  updateChapterSummaryAndSuggestions: (chapterId, summary, continuationSuggestions, suggestedTitle) => {
    const current = get().currentBook;
    if (!current) return;

    const cleanSummary = summary !== undefined ? normalizeMetaText(summary) : undefined;
    const cleanSuggestions =
      continuationSuggestions !== undefined ? normalizeIdeas(continuationSuggestions) : undefined;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      // Правило названия — то же, что при записи прозы: заглушку («Глава 4»)
      // заменяем осмысленным именем, авторское название не трогаем.
      const autoTitle = suggestedTitle
        ? pickChapterTitle({
            suggested: suggestedTitle,
            plan: ch.plan,
            prose: ch.content,
            number: ch.number,
          })
        : '';
      const title =
        autoTitle && !ch.titleLocked && isDefaultChapterTitle(ch.title, ch.number)
          ? autoTitle
          : normalizeChapterTitle(ch.title, ch.title);
      return withReconciledIdeas(
        {
          ...ch,
          title,
          summary: cleanSummary ?? ch.summary,
          continuationSuggestions: cleanSuggestions ?? ch.continuationSuggestions,
        },
        cleanSuggestions,
        ch.continuationSuggestions
      );
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  setChapterAnalysisPayload: (chapterId, patch) => {
    const current = get().currentBook;
    if (!current) return;
    if (Object.keys(patch).length === 0) return;

    let found = false;
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      found = true;
      const merged = {
        ...ch,
        analysisPayload: mergeChapterAnalysisPayload(ch.analysisPayload, patch),
      };
      // Жанровые нарушения с цитатой становятся якорными комментариями; без
      // цитаты остаются только в «Замечаниях», чтобы не плодить осиротевшие.
      const added = commentsFromCritique(
        merged.content,
        tryParseCritique(merged.analysisPayload.critic ?? ''),
        merged.reviewComments
      );
      return added.length > 0
        ? { ...merged, reviewComments: [...(merged.reviewComments ?? []), ...added] }
        : merged;
    });
    if (!found) return;

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  recordIdeasInWork: (chapterId, ideas) => {
    const current = get().currentBook;
    if (!current) return;

    const clean = normalizeIdeas(ideas);
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      if (clean.length === 0) {
        // Пустой выбор = «в работу ничего не взято»: поле снимается целиком,
        // чтобы в документе книги не оставалось пустого массива.
        const { ideasInWork: _cleared, ...rest } = ch;
        return rest;
      }
      return { ...ch, ideasInWork: clean };
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  addAuthorIdea: (chapterId, text) => {
    const current = get().currentBook;
    if (!current) return;

    const idea = normalizeIdeas([text])[0];
    if (!idea) return;

    let changed = false;
    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      const before = normalizeIdeas(ch.authorIdeas);
      const after = normalizeIdeas([...before, idea]);
      // Такая идея уже есть — дубль не повод переписывать книгу.
      if (after.length === before.length) return ch;
      changed = true;
      return { ...ch, authorIdeas: after };
    });
    if (!changed) return;

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  removeAuthorIdea: (chapterId, text) => {
    const current = get().currentBook;
    if (!current) return;

    const key = normalizeIdeas([text])[0]?.toLowerCase();
    if (!key) return;

    let changed = false;
    const chapters: Chapter[] = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      const before = normalizeIdeas(ch.authorIdeas);
      const after = before.filter(item => item.toLowerCase() !== key);
      if (after.length === before.length) return ch;
      changed = true;
      if (after.length === 0) {
        const { authorIdeas: _cleared, ...rest } = ch;
        return rest as Chapter;
      }
      return { ...ch, authorIdeas: after };
    });
    if (!changed) return;

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  updateBookStyle: styleConfig => {
    const current = get().currentBook;
    if (!current) return;

    const updated: Book = {
      ...current,
      styleConfig,
      updatedAt: Date.now(),
    };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  updateGenerationConfig: config => {
    const current = get().currentBook;
    if (!current) return;

    const updated: Book = {
      ...current,
      generationConfig: config,
      updatedAt: Date.now(),
    };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  replaceChapterContents: entries => {
    const current = get().currentBook;
    if (!current || entries.length === 0) return;
    const byId = new Map(entries.map(entry => [entry.chapterId, entry] as const));
    const stamp = Date.now();
    let touched = false;
    const chapters = current.chapters.map(ch => {
      const entry = byId.get(ch.id);
      if (!entry) return ch;
      touched = true;
      const update = applyContentUpdate(ch, {
        content: entry.content,
        stamp,
        saveSnapshot: entry.saveSnapshot !== false,
        snapshotDesc: entry.snapshotDesc,
        snapshotSource: 'ai',
      });
      if (update.reviewComments?.length) {
        update.reviewComments = rebaseReviewComments(update.content, update.reviewComments);
      }
      return update;
    });
    if (!touched) return;
    const updated: Book = { ...current, chapters, updatedAt: stamp };
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  setBookTokenBudget: tokens => {
    const current = get().currentBook;
    if (!current) return;
    const value =
      typeof tokens === 'number' && Number.isFinite(tokens) && tokens > 0
        ? Math.round(tokens)
        : undefined;
    const updated: Book = { ...current, updatedAt: Date.now() };
    if (value === undefined) delete updated.tokenBudget;
    else updated.tokenBudget = value;
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  updateFinaleConfig: patch => {
    const current = get().currentBook;
    if (!current) return;

    const updated: Book = {
      ...current,
      finaleConfig: { ...(current.finaleConfig || {}), ...patch },
      updatedAt: Date.now(),
    };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  applyFinalePlan: (plan, opts) => {
    const current = get().currentBook;
    if (!current) return;

    const { chapters, lastPlan } = applyFinalePlanToChapters(current.chapters, plan, {
      applyChapters: opts?.applyChapterChanges !== false,
      targetChapterCount: opts?.targetChapterCount,
    });

    const updated: Book = {
      ...current,
      chapters,
      finaleConfig: {
        ...(current.finaleConfig || {}),
        mode: plan.mode,
        lastPlan,
        earlyPlanDone: true,
      },
      updatedAt: Date.now(),
    };

    const prevActiveId = get().activeChapterId;
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: chapters.some(ch => ch.id === prevActiveId)
        ? prevActiveId
        : chapters[0]?.id || null,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  markPlotLinesAsHook: (names, reason) => {
    const current = get().currentBook;
    if (!current || names.length === 0) return;

    const keys = new Set(names.map(name => name.trim().toLowerCase()).filter(Boolean));
    if (keys.size === 0) return;

    const hookReason =
      normalizeResolutionSummary(reason) ||
      'Оставлена открытой как завязка для продолжения: в книге развязки нет.';

    const plotLines = current.entities.plotLines.map(line => {
      if (!keys.has(line.name.trim().toLowerCase())) return line;
      // Развязку из текста ручной отметкой не переписываем: закрытие сильнее.
      if (isPlotLineClosedStatus(line.status)) return line;
      return {
        ...line,
        status: 'abandoned' as const,
        resolutionSummary: hookReason,
      };
    });

    const updated: Book = {
      ...current,
      entities: { ...current.entities, plotLines },
      updatedAt: Date.now(),
    };
    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  setBookPipeline: pipeline => {
    const current = get().currentBook;
    if (!current) return;

    const updated: Book = { ...current, updatedAt: Date.now() };
    if (pipeline) {
      updated.pipeline = pipeline;
    } else {
      delete updated.pipeline;
    }
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  setBookPromptSet: setId => {
    const current = get().currentBook;
    if (!current) return;

    // Сборник живёт на своём наборе по типу: запись поля ничего не изменит, и
    // делать вид, что изменила, нельзя (иначе UI покажет выбранное, которого нет).
    if (resolvePromptSetId(current) === 'collection' && setId !== 'collection') return;
    // И обратно: книге набор сборника не назначается — его тексты держат
    // дисциплину рассказов, которой у книги нет.
    if (setId === 'collection') return;

    const updated: Book = { ...current, updatedAt: Date.now() };
    if (!setId || setId === 'base') {
      delete updated.promptSetId;
    } else {
      updated.promptSetId = normalizePromptSetId(setId);
    }
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  setCreativeBrief: brief => {
    const current = get().currentBook;
    if (!current) return;

    const updated: Book = { ...current, updatedAt: Date.now() };
    if (brief) {
      updated.creativeBrief = brief;
    } else {
      delete updated.creativeBrief;
    }
    // Новый разбор брифа снова показывает его: отметка скрытия снимается.
    delete updated.creativeBriefDismissed;
    // Бриф изменился — прежняя структура устарела, отметка применения снимается.
    delete updated.briefSeedAppliedAt;
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  setCreativeBriefDismissed: dismissed => {
    const current = get().currentBook;
    if (!current) return;

    const updated: Book = { ...current, updatedAt: Date.now() };
    if (dismissed) {
      updated.creativeBriefDismissed = true;
    } else {
      delete updated.creativeBriefDismissed;
    }
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  saveBookSummaries: (bookId, summaries) => {
    patchStoredBook(bookId, { summaries });
  },

  markBookCompleted: bookId => {
    patchStoredBook(bookId, { completedAt: Date.now() });
  },

  clearBookCompleted: bookId => {
    // `undefined` выпадает при сериализации — поле просто исчезает из документа.
    patchStoredBook(bookId, { completedAt: undefined });
  },

  createContinuationBook: (source, options) => {
    const seed = buildContinuationSeed(source, options);
    const created = get().createNewBook(
      seed.title,
      seed.genre,
      seed.synopsis,
      seed.styleConfig,
      seed.generationConfig,
      undefined,
      seed.targetAudience,
      seed.kind
    );

    const updated: Book = {
      ...created,
      seriesId: seed.seriesId,
      pipeline: volumePipeline(resolveBookPipeline(source)),
      entities: {
        ...created.entities,
        plotLines: seedSeriesArcs([], 1, source.entities.plotLines)[0].map(line => {
          // У отдельного продолжения свой состав персонажей.
          delete line.involvedCharacters;
          return line;
        }),
      },
      continuedFrom: seed.continuedFrom,
      updatedAt: Date.now(),
    };
    saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: updated.chapters[0]?.id || null,
      bookList: getBookList(),
    });
    return updated;
  },

  createSeriesFromBook: (source, plan, options) => {
    // Источник входит в цикл тем же `seriesId`, что и тома: иначе `seriesBible`
    // не увидит оригинал и канон серии будет неполным. Меняется только метка,
    // текст и главы источника остаются как есть.
    const seriesId = source.seriesId || source.id;
    const sourceInSeries = withSeriesMembership(source, seriesId);
    if (!source.seriesId) patchStoredBook(source.id, { seriesId });

    const volumes = buildSeriesVolumes(sourceInSeries, plan, options);
    const saved: Book[] = [];
    for (const volume of volumes) {
      const result = saveBookToStorage(volume);
      if (result.success) saved.push(volume);
    }
    set({ bookList: getBookList() });
    return saved;
  },

  touchBibleUpdatedAt: () => {
    const current = get().currentBook;
    if (!current) return;
    const updated: Book = { ...current, bibleUpdatedAt: Date.now() };
    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  markBibleCompacted: chapterNumber => {
    const current = get().currentBook;
    if (!current) return;
    const updated: Book = {
      ...current,
      lastCompactedChapter: Math.max(current.lastCompactedChapter ?? 0, chapterNumber),
    };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  applyBookOutline: (outline, acts) => {
    const current = get().currentBook;
    if (!current || outline.length === 0) return;

    const chapters: Chapter[] = outline.map((item, idx) => ({
      id: generateId(),
      number: idx + 1,
      title: normalizeChapterTitle(item.title, `Глава ${idx + 1}`),
      plan: item.plan?.trim() || '',
      content: '',
      entitiesChanged: [],
      contentHistory: [],
      wordCount: 0,
      ...(item.scenePlan ? { scenePlan: item.scenePlan } : {}),
    }));

    const updated: Book = {
      ...current,
      chapters,
      ...(acts && acts.length > 0 ? { acts } : {}),
      updatedAt: Date.now(),
    };

    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: chapters[0].id,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  applyCollectionOutline: outline => {
    const current = get().currentBook;
    if (!current || outline.length === 0) return;
    const updated = applyCollectionOutlineToBook(current, outline);
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: updated.chapters[0]?.id || null,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  addStory: input => {
    const current = get().currentBook;
    if (!current) return null;
    const updated = addStoryToBook(current, input);
    const created = updated.stories?.[updated.stories.length - 1] ?? null;
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: updated.chapters[updated.chapters.length - 1]?.id || null,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
    return created;
  },

  updateStory: (storyId, patch) => {
    const current = get().currentBook;
    if (!current) return;
    const updated = updateStoryInBook(current, storyId, patch);
    if (updated === current) return;
    // Название рассказа попадает в промпт и в контекст — кэш сбрасывается.
    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({ currentBook: updated, bookList: getBookList() });
  },

  deleteStory: storyId => {
    const current = get().currentBook;
    if (!current) return;
    const updated = deleteStoryFromBook(current, storyId);
    if (!updated || updated === current) return;
    const activeId = get().activeChapterId;
    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: updated.chapters.some(ch => ch.id === activeId)
        ? activeId
        : updated.chapters[0]?.id || null,
      bookList: getBookList(),
    });
  },

  updateCollectionFrame: canon => {
    const current = get().currentBook;
    if (!current) return;
    const updated = updateCollectionFrameInBook(current, canon);
    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  applyBriefSeed: (seed, opts) => {
    const current = get().currentBook;
    if (!current) return;

    // `chapters: false` — сид даёт только сущности и линии: названия глав в этом
    // случае кладёт «Архитектор книги» (мастер настройки).
    const updated = applyBriefSeedToBook(current, seed, { chapters: opts?.chapters });
    invalidateContextCache(current.id);
    const res = saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: updated.chapters[0]?.id || null,
      bookList: getBookList(),
      lastQuotaError: res.isQuotaExceeded ? res.error || null : null,
    });
  },

  revertChapterVersion: (chapterId, snapshotId) => {
    const current = get().currentBook;
    if (!current) return;

    const targetChapter = current.chapters.find(ch => ch.id === chapterId);
    if (!targetChapter) return;

    const snapshot = targetChapter.contentHistory.find(s => s.id === snapshotId);
    if (!snapshot) return;

    // Срез может быть патчем — текст собираем по цепочке. Обрыв цепочки
    // означает «версия недоступна»: откатывать нечего, молча пишем мусор нельзя.
    const text = materializeSnapshot(targetChapter.contentHistory, snapshotId);
    if (text === null) return;

    // Текущий текст становится срезом, затем пишем текст выбранной версии.
    get().updateChapterContent(
      chapterId,
      text,
      true,
      `Откат к версии от ${new Date(snapshot.timestamp).toLocaleTimeString()}`,
      undefined,
      undefined,
      undefined,
      'revert'
    );
  },

  deleteChapter: chapterId => {
    const current = get().currentBook;
    // У сборника удаление проходит через структуру рассказов: последняя глава
    // рассказа уносит рассказ целиком, а последний рассказ удалить нельзя.
    const updated = current?.stories?.length
      ? deleteChapterKeepingStories(current, chapterId)
      : current && current.chapters.length > 1
        ? {
            ...current,
            chapters: current.chapters
              .filter(ch => ch.id !== chapterId)
              .map((ch, idx) => ({ ...ch, number: idx + 1 })),
            updatedAt: Date.now(),
          }
        : null;
    if (!current || !updated) return;

    const nextActiveId =
      get().activeChapterId === chapterId
        ? updated.chapters[0]?.id || null
        : get().activeChapterId;

    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({
      currentBook: updated,
      activeChapterId: nextActiveId,
      bookList: getBookList(),
    });
  },

  updateChapterTitle: (chapterId, title, options) => {
    const current = get().currentBook;
    if (!current) return;

    const chapters = current.chapters.map(ch => {
      if (ch.id !== chapterId) return ch;
      // Авторское название — контракт: Plan/World могут предложить своё, но не
      // перезаписать уже выбранное. Правка автором снова разрешает и фиксирует.
      if (options?.source === 'ai' && ch.titleLocked) return ch;
      return {
        ...ch,
        title: normalizeChapterTitle(title, ch.title),
        ...(options?.source === 'author' ? { titleLocked: true } : {}),
      };
    });

    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  reorderChapters: (fromIndex, toIndex) => {
    const current = get().currentBook;
    if (!current) return;

    // Сборник: перенос главы меняет рассказ по соседям, иначе границы рассказа
    // разорвались бы (группировка идёт по смежным главам).
    if (current.stories?.length) {
      const reordered = reorderChaptersKeepingStories(current, fromIndex, toIndex);
      if (reordered === current) return;
      const activeId = get().activeChapterId;
      invalidateContextCache(current.id);
      saveBookToStorage(reordered);
      set({
        currentBook: reordered,
        activeChapterId: reordered.chapters.some(ch => ch.id === activeId)
          ? activeId
          : reordered.chapters[0]?.id || null,
        bookList: getBookList(),
      });
      return;
    }

    const chapters = [...current.chapters];
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= chapters.length ||
      toIndex >= chapters.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const [moved] = chapters.splice(fromIndex, 1);
    chapters.splice(toIndex, 0, moved);
    const renumbered = chapters.map((ch, idx) => ({ ...ch, number: idx + 1 }));

    const updated: Book = { ...current, chapters: renumbered, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  ...createEntityActions(set, get),
  ...createTermActions(set, get),
  ...createStageMarkActions(set, get),
  ...createProvenanceActions(set, get),
  ...createWizardDraftActions(set, get),
  ...createBookContinuationActions(set, get),
  ...createChapterHistoryActions(set, get),
  ...createCopyActions(set, get),

  /**
   * Телеметрия прогона этапа. Аналитика — слой чтения: запись не вызывает API,
   * не правит текст и не инвалидирует кэш контекста (иначе каждый прогон тратил
   * бы токены на пересборку контекста).
   *
   * Жизненный цикл `pendingRun`:
   *  - старт: pending создаётся, если его нет **или** он начался с другой версии
   *    текста (`textUpdatedAt !== база`) — прошлый брошен. База — версия на
   *    старте прогона (`options.textUpdatedAt`), иначе текущая версия текста;
   *  - промоушен делает `updateChapterContent` (см. правило там);
   *  - иначе pending сбрасывается, `run` не трогается: ручная правка видна как
   *    `run.textUpdatedAt !== contentUpdatedAt` и попадает в «Ограничения».
   */
  recordStageRun: (chapterId, entry, options) => {
    const current = get().currentBook;
    if (!current) return;
    const chapter = current.chapters.find(ch => ch.id === chapterId);
    if (!chapter) return;

    // Версия, из которой стартовал прогон: у отложенного применения (предложение
    // редактуры) это версия на старте, а не текущая на момент записи.
    const textVersion = options?.textUpdatedAt ?? chapter.contentUpdatedAt;
    const prev = chapter.pendingRun;
    const sameTextVersion = prev?.textUpdatedAt === textVersion;
    // Первый этап фиксирует условия прогона; дальше они не перезаписываются.
    const base: ChapterRunInfo =
      sameTextVersion && prev
        ? prev
        : {
            textUpdatedAt: textVersion,
            stages: [],
            styleFingerprint: buildStyleFingerprint(current),
            wordRange: resolveChapterWordRange(current),
            pipelineId: resolveBookPipeline(current).id,
          };

    const pendingRun: ChapterRunInfo = {
      ...base,
      stages: [...base.stages.filter(stage => stage.agentId !== entry.agentId), entry],
    };

    const chapters = current.chapters.map(ch =>
      ch.id === chapterId ? { ...ch, pendingRun } : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  updateChapterStyleFeedback: (chapterId, updater) => {
    const current = get().currentBook;
    if (!current) return;
    const chapters = current.chapters.map(ch =>
      ch.id === chapterId ? applyStyleFeedbackUpdate(ch, updater) : ch
    );
    const updated: Book = { ...current, chapters, updatedAt: Date.now() };
    saveBookToStorage(updated);
    set({ currentBook: updated });
  },

  undoLastEntityApply: () => {
    const snapshot = get().lastEntityApply;
    const current = get().currentBook;
    // Снимок принадлежит книге: после переключения книги отменять нечего.
    if (!snapshot || !current || snapshot.bookId !== current.id) return false;

    const chapters = current.chapters.map(ch =>
      ch.id === snapshot.chapterId
        ? {
            ...ch,
            entitiesChanged: snapshot.chapterEntitiesChanged,
            emotionalScore: snapshot.chapterEmotionalScore,
          }
        : ch
    );

    const updated: Book = {
      ...current,
      entities: snapshot.entities,
      chapters,
      bibleUpdatedAt: snapshot.bibleUpdatedAt,
      bibleActualizedThroughChapter: snapshot.bibleActualizedThroughChapter,
      bibleActualizedChapterIds: snapshot.bibleActualizedChapterIds,
      updatedAt: Date.now(),
    };

    invalidateContextCache(current.id);
    saveBookToStorage(updated);
    set({ currentBook: updated, lastEntityApply: null });
    return true;
  },
}));

// Статус хранилища обновляется подпиской (boot + явные запросы), а не в мутациях.
subscribeStorageStatus(status => {
  useBookStore.setState({ storageStatus: status });
});

// Ошибка **отложенной** записи приходит уже после мутации — показываем плашку.
// Квота и прочие сбои разведены: у них разные советы пользователю (бэкап против
// «проверьте доступ к хранилищу»), а раньше второй тип молчал.
subscribeStoragePersistErrors(info => {
  if (info.isQuotaExceeded) {
    useBookStore.setState({ lastQuotaError: info.message });
  } else {
    useBookStore.setState({ lastStorageError: info.message });
  }
});
