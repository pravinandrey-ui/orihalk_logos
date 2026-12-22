import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Book,
  BookForm,
  BookKind,
  ChapterWordRange,
  GenerationStepId,
  TargetAudience,
} from '../../types/book';
import { DEFAULT_CHAPTER_WORD_RANGE, STORY_CHAPTER_COUNT_MAX } from '../../utils/chapterVolume';
import { LLMProvider } from '../../types/api';
import { useBookStore } from '../../stores/useBookStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { useAgentStore } from '../../stores/useAgentStore';
import { AgentConfig } from '../../types/agent';
import { buildStyleInstruction } from '../../data/styleInstruction';
import { getEffectiveGenres, getPopularGenres } from '../../data/genreCatalogue';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';
import { buildGenreResolver } from '../../utils/genreOverlay';
import { sessionOrDefaultChannel } from '../../utils/launchChannel';
import { canAdaptPrompts, runPromptAdapter } from '../../agents/runner';
import type { AdaptedPromptMap } from '../../agents/runner';
import {
  DEFAULT_CHAPTERS_PER_STORY,
  DEFAULT_COLLECTION_CHAPTER_WORD_RANGE,
  DEFAULT_COLLECTION_STORY_COUNT,
} from '../../utils/collectionDefaults';
import {
  CreativeBrief,
  countRecognizedComponents,
  missingHighLeverageComponents,
  parseCreativeBrief,
} from '../../types/creativeBrief';
import type { AuthorStyleProfile } from '../../data/schemas';
import { showSuccess } from '../../utils/toast';
import { buildBriefIdeaPrompt, type BriefIdeaPromptContext } from '../../utils/externalPrompt';
import { PipelineStage, StageMode, StageModelRoute } from '../../types/pipeline';
import { buildBookPipeline as buildBookPipelineFromSettings } from './wizard/buildBookPipeline';
import { buildWizardEstimateBook } from './wizard/wizardEstimateBook';
import { readWizardDraftFromBook, useWizardDraftBook } from './wizard/useWizardDraftBook';
import { finishWizard } from './wizard/finishWizard';
import { clampDraftStep, defaultDraftStageModes, fromWizardDraft } from './wizard/wizardDraft';
import { applyDraftFields, toDraftFields } from './wizard/wizardDraftState';
import { useWizardStageEditing } from './wizard/useWizardStageEditing';
import type { BriefSeed } from '../../utils/briefSeed';
import type { PromptAdapterResult } from '../workspace/PromptAdapterDiff';
import { estimateChapterTokens } from '../../utils/tokenEstimate';
import {
  STEP_TO_DEFAULT_AGENT,
  STEP_TO_ICON,
  STEP_TO_KIND,
  canFinishWizard,
  insertBeforeWorld,
  matchStageModePreset,
  orderWizardSteps,
  StageModePresetId,
} from './setupWizardConfig';
import { STEP_LABELS } from '../../data/generationSteps';
import { formFromBookKind, formToBookKind } from '../../data/workTypes';
import {
  DEFAULT_WIZARD_MODE,
  modeToSteps,
  stepsForKind,
  type WizardMode,
} from './wizard/wizardMode';
import { ModalShell } from '../ui/modal-shell';
import { TEMP_PRESETS, WIZARD_STEP_DESCRIPTIONS, wizardFlowSteps, type TempPreset } from './setupWizardConfig';
import { WizardFooter } from './wizard/WizardFooter';
import { WizardStepHeader } from './wizard/WizardStepHeader';
import { WizardHeader } from './wizard/WizardHeader';
import { BookIdeaDialog } from './wizard/BookIdeaDialog';
import { useBookIdeaApply } from './wizard/useBookIdeaApply';
import { WizardStepIdeaStyle } from './wizard/WizardStepIdeaStyle';
import { WizardStepBookBasics } from './wizard/WizardStepBookBasics';
import { promptSetForGenres } from '../../data/genreSets';
import type { PromptSetId } from '../../agents/prompts/sets';
import { WizardStepScope } from './wizard/WizardStepScope';
import { WizardStepAgents } from './wizard/WizardStepAgents';
import { WizardStepLaunch } from './wizard/WizardStepLaunch';
import type { StructureChatResult } from './wizard/WizardStructureOption';
import { useBriefDeveloper, useBriefGriller } from './wizard/useBriefDeveloper';
import { buildBriefDoctor } from '../../utils/briefDoctor';
import {
  buildBriefGrillExternalPrompt,
  parseBriefGrillQuestionsOrNull,
} from '../../agents/runner';
import { CustomStyleWizard } from '../style/CustomStyleWizard';
import { useMannerSelection, type MannerValue } from '../style/useMannerSelection';
import { askConfirm } from '../../utils/confirmAction';
import { readOnboardingSurvey } from '../../utils/onboardingSurvey';

/** Стартовый состав этапов авторского режима задаётся в одном месте. */
const WIZARD_INITIAL_STEPS = modeToSteps(DEFAULT_WIZARD_MODE);

interface SetupWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete: (book: Book, options: { startGeneration: boolean }) => void;
  /** Тип создаваемого проекта: книга (по умолчанию) или рассказ. */
  bookKind?: BookKind;
  /** Авторская форма из верхнего фильтра библиотеки (роман, повесть…). */
  initialForm?: BookForm | null;
  /** id книги-черновика: мастер открыт по «Продолжить настройку». */
  resumeBookId?: string | null;
  /** Переключиться на другую незавершённую настройку из шапки мастера. */
  onResumeDraft?: (bookId: string) => void;
}

/**
 * Режимы этапов по умолчанию — из настроек («Канал по умолчанию»).
 *
 * Мастер не выбирает канал за автора: новый этап стартует с тем же каналом, что
 * и вся настройка. Уже настроенные этапы книг это не трогает — их режим живёт в
 * пайплайне книги.
 */
export const SetupWizard: React.FC<SetupWizardProps> = ({
  open,
  onOpenChange,
  onComplete,
  bookKind = 'book',
  initialForm = null,
  resumeBookId = null,
  onResumeDraft,
}) => {
  // Ответы стартового опроса — только предпочтения по умолчанию для мастера.
  const surveyPrefs = React.useMemo(() => readOnboardingSurvey(), []);
  const { showAi } = useInterfaceMode();
  const authorOnly = !showAi;
  /** Режим, который реально применяется: без ИИ всегда авторский «Я пишу сам». */
  const effectiveMode: WizardMode = authorOnly
    ? DEFAULT_WIZARD_MODE
    : (surveyPrefs.mode ?? DEFAULT_WIZARD_MODE);
  const defaultForm = useMemo(
    () =>
      initialForm ??
      (bookKind === 'book' ? surveyPrefs.form : undefined) ??
      formFromBookKind(bookKind),
    [initialForm, bookKind, surveyPrefs]
  );
  const createNewBook = useBookStore(state => state.createNewBook);
  const completeWizardDraft = useBookStore(state => state.completeWizardDraft);
  const hasKeyForProvider = useSettingsStore(state => state.hasKeyForProvider);
  // Стиль из «Придумать с ИИ» сохраняется в Библиотеку как своя манера.
  const addPreset = useLibraryStore(state => state.addPreset);

  const [step, setStep] = useState(0);
  // Диалог «Придумать с ИИ»: открывается из шапки мастера на любом шаге.
  const [ideaDialogOpen, setIdeaDialogOpen] = useState(false);
  // Черновик ранней версии схемы: книга-черновик есть, поля не восстановлены.
  const [staleDraft, setStaleDraft] = useState(false);
  // Повторный вход в «Создать книгу» предлагает продолжить последний черновик.
  // Отказ действует до следующего открытия мастера — так предложение не липнет.
  const [draftOfferDismissed, setDraftOfferDismissed] = useState(false);

  // Шаг 1 — Идея и стиль
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  // Авторский тип произведения инициализируется из технического профиля мастера.
  const [form, setForm] = useState<BookForm>(() => defaultForm);
  const kind = formToBookKind(form);
  // Совместимый вход для сценариев, которые исторически говорят техническим
  // `BookKind` (идея книги, черновик): выбор пользователя сохраняется в `form`.
  const setKind = (next: BookKind | ((prev: BookKind) => BookKind)) => {
    setForm(prev => formFromBookKind(typeof next === 'function' ? next(formToBookKind(prev)) : next));
  };
  // Целевая аудитория книги (возраст, ожидания читателя, контент-предупреждения).
  const [audience, setAudience] = useState<TargetAudience>({});
  // Стиль: жанры, одна манера, тон и свои образцы. Свободного поля жанра
  // больше нет — `book.genre` выводится из выбранных жанров (см. `genre` ниже).
  const [styleValue, setStyleValue] = useState<MannerValue>({
    selectedAuthors: [],
    selectedGenres: [],
    customToneInstructions: '',
    userQuotes: {},
  });
  // Мастер своего стиля (внешний чат) открыт.
  const [customStyleOpen, setCustomStyleOpen] = useState(false);
  // Ответ чата/модели и разобранный из него замысел. Текст живёт в состоянии
  // мастера — переход между шагами и возврат назад его не теряют.
  const [briefRaw, setBriefRaw] = useState('');
  const [creativeBrief, setCreativeBrief] = useState<CreativeBrief | null>(null);
  // Замысел пришёл из «Придумать с ИИ»: на шаге «Запуск» он уже разобран, поэтому
  // блок проработки свёрнут в строку, а не спрятан.
  const [briefFromIdea, setBriefFromIdea] = useState(false);
  /**
   * Разобранный замысел на момент чтения — не состояние с задержкой 500 мс.
   *
   * `ExternalChatAssist` показывает счётчик по живому тексту и кладёт разбор в
   * состояние с дебаунсом, поэтому быстрый клик «Создать» видел старый
   * `creativeBrief` и спрашивал «Замысел не разобран» рядом с «распознан».
   * Парсер тот же, что и у счётчика; пустое поле оставляет замысел из идеи или
   * введённый вручную — мы его не перетираем.
   */
  const briefForSave = useMemo<CreativeBrief | null>(() => {
    if (!briefRaw.trim()) return creativeBrief;
    const parsed = parseCreativeBrief(briefRaw);
    if (countRecognizedComponents(parsed) > 0) return parsed;
    // Неразобраный ввод не стирает замысел из идеи — он остаётся в книге.
    return briefFromIdea ? creativeBrief : null;
  }, [briefRaw, creativeBrief, briefFromIdea]);

  // Шаг 2 — Объём и план
  const [targetChapterCount, setTargetChapterCount] = useState(5);
  const [outlineMode, setOutlineMode] = useState<'agent' | 'manual'>('manual');
  /**
   * Структура книги — **производное** от «Способа плана»: структуру собирает
   * «Архитектор», когда способ плана — «Структура». Отдельного переключателя на
   * шаге «Запуск» нет: два места отвечали за один факт и расходились.
   */
  const generateStructure = outlineMode === 'agent';
  // Сборник: рассказы и главы в рассказе. Число глав — производное от них.
  const [storyCount, setStoryCount] = useState(DEFAULT_COLLECTION_STORY_COUNT);
  const [chaptersPerStory, setChaptersPerStory] = useState(DEFAULT_CHAPTERS_PER_STORY);
  // Целевой объём главы — уходит в generationConfig книги.
  const [chapterWordRange, setChapterWordRange] = useState<ChapterWordRange>(
    DEFAULT_CHAPTER_WORD_RANGE
  );
  // Объём главы необязателен: по умолчанию не ограничиваем главу числом слов.
  const [limitChapterVolume, setLimitChapterVolume] = useState(false);

  // Значения по умолчанию — из настроек API, а не из констант: иначе мастер
  // показывал бы «DeepSeek», хотя автор давно работает на другом провайдере.
  const settingsProvider = useSettingsStore(state => state.settings.defaultProvider);
  const settingsFallback = useSettingsStore(state => state.settings.fallbackProvider);

  // Шаг «Как работают агенты» — провайдеры книги. Совпадение с настройками
  // означает «ничего не пишем в этапы»: правка под книгу живёт в её маршруте.
  const [defaultProvider, setDefault] = useState<LLMProvider>(settingsProvider);
  const [fallbackProvider, setFallback] = useState<LLMProvider | 'none'>(settingsFallback);
  // Режим работы: по умолчанию авторский «Я пишу сам». Задаёт стартовый
  // состав этапов (дальше он редактируется).
  const [mode, setMode] = useState<WizardMode>(effectiveMode);
  const flowSteps = useMemo(() => wizardFlowSteps(mode), [mode]);
  // «По жанру» — умолчание мастера: температуры жанрового набора уже действуют,
  // поэтому в конфиг при создании ничего не пишется.
  const [tempPreset, setTempPreset] = useState<TempPreset>('genre');
  // Набор промптов: подсказка по выбранным жанрам, переопределяемая вручную.
  // В книгу попадает только через `setBookPromptSet` на завершении мастера.
  const [promptSetOverride, setPromptSetOverride] = useState<PromptSetId | null>(null);

  // Шаг 4 — состав пайплайна главы (порядок нормализует «Мир» последним)
  const [steps, setSteps] = useState<GenerationStepId[]>(() =>
    stepsForKind(formToBookKind(defaultForm), effectiveMode)
  );
  const [pauseBetweenChapters, setPauseBetweenChapters] = useState(true);

  // Шаг 6 — Пайплайн и агенты: режим каждого шага (api / external / auto) + пресет.
  const [stageModes, setStageModes] =
    useState<Record<GenerationStepId, StageMode>>(defaultDraftStageModes);
  // Выбранный внешний чат для каждого этапа (актуален только при режиме ≠ api).
  const [stageChats, setStageChats] = useState<Partial<Record<GenerationStepId, string>>>({});
  // Стартовый пресет считается из режимов (они пришли из настроек), а не
  // объявляется «Своим»: при внешнем канале плитка «Канал» честно говорит
  // «Бесплатный», хотя автор ничего не нажимал.
  const [stageModePreset, setStageModePreset] = useState<StageModePresetId>(() =>
    matchStageModePreset(defaultDraftStageModes(), WIZARD_INITIAL_STEPS)
  );
  // Свои (не встроенные) агенты, добавленные в пайплайн главы.
  const [customStages, setCustomStages] = useState<PipelineStage[]>([]);

  // Шаг 4 — Запуск: адаптация промптов (до первой генерации) и параметры прогона.
  const [startNow, setStartNow] = useState(false);
  const [adaptPrompts, setAdaptPrompts] = useState(false);
  // Структура собирается из разбора брифа детерминированно; ИИ-уточнение
  // («Сеятель») — необязательная галочка (нужен API-ключ), по умолчанию выключена.
  const [refineSeedWithAi, setRefineSeedWithAi] = useState(false);
  // Каналы служебных агентов: «Сеятель» и «Адаптер» работают через API или чат.
  // Канал — выбор автора в сессии, в книгу он не пишется.
  const [chatSeed, setChatSeed] = useState<BriefSeed | null>(null);
  // Стартовое значение — от шва: сессия рабочей зоны → настройка приложения.
  // Выбор внутри мастера сильнее (это «иное в конкретном месте»).
  const [adapterChannel, setAdapterChannel] =
    useState<'api' | 'external'>(sessionOrDefaultChannel);
  const [adapterChatResult, setAdapterChatResult] = useState<PromptAdapterResult | null>(null);
  // Канал «Архитектора» — тот же выбор автора, что у Адаптера: стартовое значение
  // от шва, в книгу не пишется. Разобранная в чате структура живёт в сессии.
  const [structureChannel, setStructureChannel] =
    useState<'api' | 'external'>(sessionOrDefaultChannel);
  const [structureChat, setStructureChat] = useState<StructureChatResult | null>(null);
  const [isAdapting, setIsAdapting] = useState(false);
  const [adaptationMessage, setAdaptationMessage] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  // Тело модалки: смена шага возвращает прокрутку к заголовку шага, иначе автор
  // попадает в середину нового экрана (шаги разной высоты).
  const bodyRef = useRef<HTMLDivElement | null>(null);
  // Текущий подшаг создания («Сборка структуры…», «Создание книги…») для прогресс-панели.
  const [creatingSubstep, setCreatingSubstep] = useState<string | null>(null);
  // Подсказка после «Архитектора»: сколько названий дала модель («8 из 12»).
  const [structureTitleNote, setStructureTitleNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Мягкая отмена создания: флаг проверяется между подшагами (прерывание между подстепами).
  const cancelRequestedRef = useRef(false);
  // Отмена состоялась: остаёмся на шаге «Запуск» и показываем пометку вместо ошибки.
  const [createCancelled, setCreateCancelled] = useState(false);

  // Оверлей Библиотеки: свои жанры, популярная полка и скрытия.
  const overlay = useLibraryStore(state => state.overlay);

  // Тип произведения из пропа: при переоткрытии мастера подхватываем актуальный
  // выбор родителя (напр. «Начать рассказ» предвыбирает `story`). Провайдеры
  // берём из настроек API: правка под книгу начинается с глобальных значений,
  // а не с констант мастера.
  useEffect(() => {
    if (!open) return;
    setForm(defaultForm);
    setDefault(settingsProvider);
    setFallback(settingsFallback);
    // Без ИИ черновик и опросы не могут включить режимы помощников.
    if (authorOnly) {
      setMode(DEFAULT_WIZARD_MODE);
      setSteps(stepsForKind(formToBookKind(defaultForm), DEFAULT_WIZARD_MODE));
    }
  }, [open, bookKind, initialForm, settingsProvider, settingsFallback, authorOnly, defaultForm]);

  // Возврат в незавершённую настройку: поля и шаг читаются из книги-черновика.
  // Гидратация идёт один раз на книгу, иначе любая правка поля возвращала бы
  // состояние к сохранённому и стирала только что набранное.
  const hydratedRef = useRef<string | null>(null);

  const hydrateDraft = useCallback((bookId: string) => {
    hydratedRef.current = bookId;
    // Сессионные результаты другого черновика не должны переезжать в этот:
    // иначе ответ «Сеятеля»/«Адаптера»/«Архитектора» и чаты этапов от прошлой
    // книги применялись бы к новой.
    setChatSeed(null);
    setAdapterChatResult(null);
    setStructureChat(null);
    setStageChats({});
    const draftRecord = readWizardDraftFromBook(bookId);
    const restored = fromWizardDraft(draftRecord ?? undefined);
    // Черновик есть, а поля не восстановлены — ранняя версия схемы. Это не
    // ошибка: мастер открывается чистым и говорит об этом одной тихой строкой.
    setStaleDraft(Boolean(draftRecord) && !restored);
    if (!restored) return;
    applyDraftFields(restored, {
      setTitle,
      setSynopsis,
      setKind,
      setForm,
      setAudience,
      setStyle: value => setStyleValue({ ...value, userQuotes: {} }),
      setBriefRaw,
      setCreativeBrief,
      setTargetChapterCount,
      setOutlineMode,
      setStoryCount,
      setChaptersPerStory,
      setChapterWordRange,
      setLimitChapterVolume,
      setDefaultProvider: setDefault,
      setFallbackProvider: setFallback,
      setTempPreset,
      setMode,
      setSteps,
      setPauseBetweenChapters,
      setStartNow,
      setAdaptPrompts,
      setRefineSeedWithAi,
      setPromptSetOverride,
      setCustomStages,
      setStageModes,
      setStageModePreset,
    });
    // Восстановленный черновик мог хранить ИИ-режим и ИИ-флаги — без ИИ они
    // не применяются: книга создаётся авторским путём.
    if (authorOnly) {
      setMode(DEFAULT_WIZARD_MODE);
      setSteps(modeToSteps(DEFAULT_WIZARD_MODE));
      setOutlineMode('manual');
      setStartNow(false);
      setAdaptPrompts(false);
      setRefineSeedWithAi(false);
      setBriefRaw('');
      setCreativeBrief(null);
      setBriefFromIdea(false);
      setChatSeed(null);
      setAdapterChatResult(null);
      setStructureChat(null);
    }
    const restoredMode = authorOnly ? DEFAULT_WIZARD_MODE : (restored.mode ?? DEFAULT_WIZARD_MODE);
    setStep(clampDraftStep(draftRecord?.step ?? 0, wizardFlowSteps(restoredMode).length));
  }, [authorOnly]);

  useEffect(() => {
    if (!open || !resumeBookId) {
      hydratedRef.current = null;
      setStaleDraft(false);
      return;
    }
    if (hydratedRef.current === resumeBookId) return;
    hydrateDraft(resumeBookId);
  }, [open, resumeBookId, hydrateDraft]);

  // Гидратация и смена режима интерфейса не должны оставлять включёнными
  // ИИ-переключатели: без ИИ их просто нет на экране, и запускать нечего.
  useEffect(() => {
    if (!authorOnly || !open) return;
    setMode(DEFAULT_WIZARD_MODE);
    setOutlineMode('manual');
    setStartNow(false);
    setAdaptPrompts(false);
    setRefineSeedWithAi(false);
    setIdeaDialogOpen(false);
    setCustomStyleOpen(false);
  }, [authorOnly, open]);

  // Каждое открытие мастера заново предлагает последний черновик из Библиотеки:
  // крестик очищает форму, но не работу — возврат не должен зависеть от того,
  // помнит ли автор номер карточки.
  useEffect(() => {
    if (open) setDraftOfferDismissed(false);
  }, [open]);

  /**
   * Прокрутка тела наверх при смене шага (и при старте создания): шаг
   * открывается с заголовка. Пишем в `useLayoutEffect`, чтобы сброс случился до
   * отрисовки — иначе видно рывок от середины прошлого шага к началу нового.
   */
  useLayoutEffect(() => {
    if (!open) return;
    const node = bodyRef.current;
    if (node) node.scrollTop = 0;
  }, [open, step, isCreating]);

  // Смена режима меняет длину потока шагов: поздний шаг из полного мастера
  // схлопывается в единственный экран «О книге», а не остаётся за границей.
  useEffect(() => {
    if (step >= flowSteps.length) setStep(flowSteps.length - 1);
  }, [flowSteps.length, step]);

  // Рассказ — короткая форма: не даём числу глав выйти за верхнюю границу жанра.
  useEffect(() => {
    if (kind === 'story') {
      setTargetChapterCount(prev => Math.min(prev, STORY_CHAPTER_COUNT_MAX));
    }
  }, [kind]);

  // Сборник: объём главы — короткая форма, а число глав считается из рассказов.
  useEffect(() => {
    if (kind !== 'collection') return;
    setChapterWordRange({ ...DEFAULT_COLLECTION_CHAPTER_WORD_RANGE });
  }, [kind]);

  useEffect(() => {
    if (kind !== 'collection') return;
    setTargetChapterCount(storyCount * chaptersPerStory);
  }, [kind, storyCount, chaptersPerStory]);

  // Единая логика манеры (одна, без весов) — та же, что в модалке
  // «Литературный стиль произведения».
  const manner = useMannerSelection({
    value: styleValue,
    onChange: patch => setStyleValue(prev => ({ ...prev, ...patch })),
  });

  const { selectedAuthors, selectedGenres, customToneInstructions: tone } = styleValue;
  // Жанр книги — производное от выбранных жанров (для промптов, storage и экспорта).
  const genre = selectedGenres.length > 0 ? selectedGenres.join(', ') : '';

  /**
   * Набор промптов новой книги: у сборника он задан типом, у книги и рассказа —
   * жанром (`promptSetForGenres`), с возможностью ручного выбора в мастере.
   */
  const autoPromptSet = useMemo<PromptSetId>(
    () => promptSetForGenres(selectedGenres) ?? 'base',
    [selectedGenres]
  );
  const effectivePromptSet: PromptSetId =
    kind === 'collection' ? 'collection' : (promptSetOverride ?? autoPromptSet);

  const allGenres = useMemo(() => getEffectiveGenres(overlay), [overlay]);
  const popularGenres = useMemo(() => getPopularGenres(overlay), [overlay]);

  /**
   * Стилевая инструкция для промпта «Проработать идею»: тот же шов, что у
   * генерации (манера → жанровое руководство → аудитория), без каталога.
   */
  const synthesisPreview = useMemo(
    () =>
      selectedAuthors.length > 0 || selectedGenres.length > 0
        ? buildStyleInstruction(
            selectedAuthors.map(a => ({
              name: a.authorName,
              styleProfile: a.styleProfile,
            })),
            selectedGenres,
            tone,
            undefined,
            audience,
            buildGenreResolver(overlay)
          )
        : '',
    [selectedAuthors, selectedGenres, tone, audience, overlay]
  );

  const resetAll = () => {
    setStep(0);
    setDetailsOpen(false);
    setIdeaDialogOpen(false);
    setStaleDraft(false);
    setTitle('');
    setSynopsis('');
    setForm(defaultForm);
    setAudience({});
    setStyleValue({
      selectedAuthors: [],
      selectedGenres: [],
      customToneInstructions: '',
      userQuotes: {},
    });
    setCustomStyleOpen(false);
    setBriefRaw('');
    setCreativeBrief(null);
    setBriefFromIdea(false);
    setChatSeed(null);
    setAdapterChannel(sessionOrDefaultChannel());
    setAdapterChatResult(null);
    setStructureChannel(sessionOrDefaultChannel());
    setStructureChat(null);
    setTargetChapterCount(5);
    setOutlineMode('manual');
    setStoryCount(DEFAULT_COLLECTION_STORY_COUNT);
    setChaptersPerStory(DEFAULT_CHAPTERS_PER_STORY);
    setChapterWordRange(DEFAULT_CHAPTER_WORD_RANGE);
    setLimitChapterVolume(false);
    setDefault(settingsProvider);
    setFallback(settingsFallback);
    setTempPreset('genre');
    setMode(effectiveMode);
    setPromptSetOverride(null);
    setSteps(stepsForKind(formToBookKind(defaultForm), effectiveMode));
    setPauseBetweenChapters(true);
    setStageModes(defaultDraftStageModes());
    setStageChats({});
    setStageModePreset(matchStageModePreset(defaultDraftStageModes(), WIZARD_INITIAL_STEPS));
    setCustomStages([]);
    setOutlineMode('manual');
    setStartNow(false);
    setAdaptPrompts(false);
    setRefineSeedWithAi(false);
    setIsAdapting(false);
    setAdaptationMessage(null);
    setCreatingSubstep(null);
    setStructureTitleNote(null);
    setError(null);
    cancelRequestedRef.current = false;
  };

  const handleClose = (next: boolean) => {
    // Крестик во время создания останавливает создание, а не молча игнорируется:
    // окно закрывать нельзя (книга уже собирается), но выход из процесса — можно.
    if (isCreating) {
      if (!next) handleCancelCreate();
      return;
    }
    if (!next) {
      resetAll();
      // Поля очищены — не притворяемся, что при следующем открытии продолжим
      // этот черновик: он остаётся в библиотеке и открывается с карточки.
      useBookStore.getState().detachWizardDraft();
    }
    onOpenChange(next);
  };

  /**
   * Смена режима задаёт **стартовый** состав этапов, а не запрет: список сразу
   * подставляется, но остаётся редактируемым в плитке «Этапы».
   */
  const handleModeChange = async (next: WizardMode) => {
    // Без ИИ плитка режима показывает одну спокойную подпись — переключать нечего.
    if (authorOnly) return;
    // Ручной состав этапов не стирается молча: сначала спрашиваем.
    const customized = JSON.stringify(steps) !== JSON.stringify(stepsForKind(kind, mode));
    if (customized) {
      const confirmed = await askConfirm({
        title: 'Сменить режим работы?',
        description:
          'Ручной состав этапов будет заменён стартовым набором выбранного режима. Настройки каналов и моделей останутся.',
        confirmLabel: 'Сменить режим',
        danger: true,
      });
      if (!confirmed) return;
    }
    setMode(next);
    setSteps(stepsForKind(kind, next));
  };

  // Смена типа больше не меняет состав этапов: режимы «Я пишу сам», «Мне
  // помогают» и «ИИ пишет» одинаковы для книги, рассказа и сборника. Ручной
  // выбор этапов и каналов не перезаписываем — в том числе при восстановлении
  // черновика с другим типом.

  // Любое изменение состава нормализует порядок: «Мир» остаётся последним.
  const toggleStep = (s: GenerationStepId) =>
    setSteps(prev => orderWizardSteps(prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]));

  const moveStep = (s: GenerationStepId, dir: -1 | 1) =>
    setSteps(prev => {
      const ordered = orderWizardSteps(prev);
      const idx = ordered.indexOf(s);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= ordered.length) return prev;
      const next = [...ordered];
      [next[idx], next[target]] = [next[target], next[idx]];
      // «Мир» после обмена возвращается на последнее место.
      return orderWizardSteps(next);
    });

  // Порядок этапов, заданный пользователем (используется в пайплайне книги).
  const orderedSteps = orderWizardSteps(steps);

  // Правка контура этапов (пресет режимов, режим/чат этапа, подсказка жанра, свои
  // агенты) — один модуль: мастер только передаёт сеттеры.
  const stageEditing = useWizardStageEditing({
    orderedSteps,
    promptSetId: effectivePromptSet,
    setSteps,
    setStageModes,
    setStageChats,
    setStageModePreset,
    setCustomStages,
  });

  /**
   * Отмена создания. Флаг прерывает сценарий между подшагами, а живой запрос
   * обрывается сразу: иначе автор ждал бы ответа модели, который уже не нужен.
   * Ошибкой это не считается — шаг остаётся открытым с пометкой «остановлено».
   */
  const handleCancelCreate = () => {
    cancelRequestedRef.current = true;
    useApiStatsStore.getState().abortActiveRequest();
  };

  /** Гипотетическая книга для оценки расхода — по текущим настройкам мастера. */
  /**
   * Гипотетическая книга мастера — **единственный** источник набора промптов для
   * адаптера, конструктора этапов и «Архитектора». Пока в заготовку передавался
   * только `kind`, все они читали базовый набор, хотя книга создавалась на
   * жанровом: адаптация переписывала не тот текст.
   */
  const estimateBook = useMemo<Book>(
    () =>
      buildWizardEstimateBook({
        kind,
        title,
        genre,
        synopsis,
        style: { selectedAuthors, selectedGenres, customToneInstructions: tone },
        creativeBrief,
        targetAudience: audience,
        promptSetId: effectivePromptSet,
        steps: orderedSteps,
        targetChapterCount,
        pauseBetweenChapters,
        chapterWordRange,
      }),
    [
      kind,
      title,
      genre,
      synopsis,
      selectedAuthors,
      selectedGenres,
      tone,
      creativeBrief,
      audience,
      effectivePromptSet,
      orderedSteps,
      targetChapterCount,
      pauseBetweenChapters,
      chapterWordRange,
    ]
  );

  // Автосохранение «без шума»: черновик пишется через стор, текущая книга не
  // переключается, тоста нет — мастер просто переживает закрытие вкладки.
  const draftBook = useWizardDraftBook({
    open,
    resumeBookId: resumeBookId ?? undefined,
    step,
    draft: toDraftFields({
      title,
      synopsis,
      kind,
      form,
      audience,
      selectedGenres,
      selectedAuthors,
      tone,
      briefRaw,
      creativeBrief: briefForSave,
      targetChapterCount,
      outlineMode,
      storyCount,
      chaptersPerStory,
      chapterWordRange,
      limitChapterVolume,
      defaultProvider,
      fallbackProvider,
      tempPreset,
      mode: authorOnly ? DEFAULT_WIZARD_MODE : mode,
      steps: orderedSteps,
      pauseBetweenChapters,
      generateStructure,
      startNow,
      adaptPrompts,
      refineSeedWithAi,
      promptSetOverride,
      customStages,
      stageModes,
      stageModePreset,
    }),
  });

  /**
   * Возврат к черновику, найденному в Библиотеке. Родитель обычно просто
   * подставляет `resumeBookId`, и гидратация идёт обычным путём. Без колбэка
   * (мастер в одиночку) восстанавливаем поля здесь же, чтобы предложение не
   * было пустой кнопкой.
   */
  const resumeOfferedDraft = () => {
    const id = draftBook.otherDraft?.id;
    if (!id) return;
    setDraftOfferDismissed(true);
    if (onResumeDraft) onResumeDraft(id);
    else hydrateDraft(id);
  };

  // Этапы пайплайна главы: встроенные по порядку, свои агенты — перед «Миром».
  const pipelineStages = useMemo<PipelineStage[]>(() => {
    const builtIn: PipelineStage[] = orderedSteps.map(step => ({
      id: step,
      agentId: STEP_TO_DEFAULT_AGENT[step],
      kind: STEP_TO_KIND[step],
      label: STEP_LABELS[step],
      icon: STEP_TO_ICON[step],
      enabled: true,
      mode: stageModes[step] ?? 'api',
    }));
    return customStages.reduce<PipelineStage[]>(
      (acc, stage) => insertBeforeWorld(acc, { ...stage, mode: stage.mode ?? 'api' }),
      builtIn
    );
  }, [orderedSteps, stageModes, customStages]);

  // Разбор расхода на главу: вход (контекст) + вывод (проза), плюс бесплатные этапы.
  const tokenEstimate = useMemo(
    () =>
      estimateChapterTokens(
        pipelineStages,
        estimateBook,
        chapterWordRange,
        hasKeyForProvider(defaultProvider)
      ),
    [pipelineStages, estimateBook, chapterWordRange, hasKeyForProvider, defaultProvider]
  );

  /**
   * Агенты выбранных этапов: их адаптирует и API, и внешний чат.
   *
   * Набор — **набор книги** (`effectivePromptSet`), а не «по типу»: жанровая
   * книга идёт на жанровых текстах, и адаптер обязан переписывать именно их.
   * Пока здесь стоял `resolvePromptSetId({ kind })`, адаптированный текст
   * происходил от базового набора и перекрывал жанровый промпт.
   */
  const adapterAgents = useMemo<AgentConfig[]>(() => {
    const agentStore = useAgentStore.getState();
    return Array.from(new Set(orderedSteps.map(s => STEP_TO_DEFAULT_AGENT[s])))
      .map(id => agentStore.getConfig(id, effectivePromptSet))
      .filter((agent): agent is AgentConfig => Boolean(agent));
  }, [orderedSteps, effectivePromptSet]);

  /** Адаптация промптов выбранных этапов под книгу — до первой генерации. */
  const runPromptAdaptation = async (): Promise<AdaptedPromptMap> => {
    // Набор типа не переписывается: для сборника выходим без вызова API.
    if (!canAdaptPrompts(estimateBook)) return {};
    return runPromptAdapter(estimateBook, adapterAgents);
  };

  /**
   * Пайплайн книги из выбранных шагов + своих агентов + per-book переопределений
   * промптов. `adaptedPrompts` передаётся явно: адаптация выполняется в момент
   * завершения мастера, а не по кнопке, и её результат живёт только в этом вызове.
   */
  const buildBookPipeline = (
    adaptedPrompts: Record<string, { systemPrompt: string }> = {},
    stepsForPipeline: GenerationStepId[] = orderedSteps.length > 0 ? orderedSteps : ['world']
  ) =>
    buildBookPipelineFromSettings({
      orderedSteps: stepsForPipeline,
      stageModes,
      stageChats,
      customStages,
      adaptedPrompts,
      stageModels: stageModelOverrides,
      stageTemperatures: stageTemperatureOverrides,
    });

  // Внешний промпт для проработки идеи в чате. Текст шаблона редактируется в
  // «Промпт-мастерской»; `null` — встроенный дефолт (прежний вывод 1:1).
  const briefPromptTemplate = useSettingsStore(state => state.briefPromptTemplate);

  /**
   * Контекст замысла — един для двух каналов: промпта внешнего чата и запроса
   * «Проработчика замысла» через API. Поэтому оба дают один и тот же разбор, а
   * стилевая часть берётся из того же предпросмотра синтеза стилей.
   */
  const briefContext = useMemo<BriefIdeaPromptContext>(
    () => ({
      title,
      genre: selectedGenres.length > 0 ? selectedGenres.join(', ') : genre || 'не задан',
      synopsis,
      tone,
      styleInstruction: synthesisPreview.trim(),
    }),
    [title, genre, synopsis, tone, selectedGenres, synthesisPreview]
  );

  const externalPrompt = useMemo(
    () => buildBriefIdeaPrompt(briefContext, briefPromptTemplate ?? undefined),
    [briefContext, briefPromptTemplate]
  );

  // «Проработать через API»: режим по умолчанию, запрос и инлайн-ошибка живут в хуке.
  const {
    source: briefSource,
    setSource: setBriefSource,
    loading: briefLoading,
    error: briefError,
    develop: handleDevelopBrief,
  } = useBriefDeveloper({
    open,
    context: briefContext,
    book: estimateBook,
    hasKey: hasKeyForProvider(defaultProvider),
    onText: setBriefRaw,
  });

  // Q14c: точечный grill по красной зоне. Тот же список пустот, что в карточке
  // здоровья; API и внешний чат возвращают вопросы одной формы.
  const doctorGaps = useMemo(
    () => buildBriefDoctor(creativeBrief).gaps,
    [creativeBrief]
  );
  const {
    loading: briefGrillLoading,
    error: briefGrillError,
    grill: handleGrillBrief,
  } = useBriefGriller({
    book: estimateBook,
    brief: creativeBrief,
    gaps: doctorGaps,
    hasKey: hasKeyForProvider(defaultProvider),
  });
  const briefGrillChatPrompt = useMemo(
    () =>
      creativeBrief && doctorGaps.length > 0
        ? buildBriefGrillExternalPrompt(estimateBook, creativeBrief, doctorGaps).prompt
        : undefined,
    [estimateBook, creativeBrief, doctorGaps]
  );

  // Название необязательно на любом шаге: мастер не допрашивает автора и не
  // запирает переходы из-за пустого поля.
  const canProceed = () => true;

  /**
   * Тон и провайдер больше не пишутся в глобальные настройки: и то и другое
   * живёт в маршруте этапов книги (`model` / `fallbackModel` / `temperature`).
   *
   * Почему: прежняя запись меняла конфиг набора промптов — общий для всех книг,
   * — и «тон под книгу» незаметно становился тоном для всех. Глобальные значения
   * автор правит в «Ключах API»; мастер только читает их как стартовую точку.
   */
  const applySettings = () => {
    // Намеренно пусто: единственное место записи тона и маршрута — пайплайн
    // книги (`buildBookPipeline`). Второй путь записи запрещён.
  };

  /**
   * Маршрут модели под книгу: только отличия от настроек API. Совпадение не
   * пишется, иначе книга завела бы копию глобальных значений и перестала их
   * обновлять.
   */
  const stageModelOverrides = useMemo(() => {
    const map: Partial<
      Record<GenerationStepId, { model?: StageModelRoute; fallbackModel?: StageModelRoute }>
    > = {};
    const primaryDiffers = defaultProvider !== settingsProvider;
    const fallbackDiffers = fallbackProvider !== settingsFallback;
    // «Без резерва» — тоже отличие, и его надо выразить явной основной моделью:
    // иначе маршрут этапа остаётся неявным, и резолвер подставляет глобальный
    // резерв, который автор только что отключил.
    const disableFallback = fallbackProvider === 'none' && settingsFallback !== 'none';
    if (!primaryDiffers && !fallbackDiffers) return map;
    for (const step of orderedSteps) {
      map[step] = {
        ...(primaryDiffers || disableFallback ? { model: { provider: defaultProvider } } : {}),
        ...(fallbackDiffers && fallbackProvider !== 'none'
          ? { fallbackModel: { provider: fallbackProvider } }
          : {}),
      };
    }
    return map;
  }, [orderedSteps, defaultProvider, settingsProvider, fallbackProvider, settingsFallback]);

  /**
   * Температура этапов под книгу. «По жанру» ничего не пишет: значения уже
   * лежат в дефолтах набора, и запись создала бы «свой» конфиг, который
   * перестанет обновляться вместе с набором.
   */
  const stageTemperatureOverrides = useMemo(() => {
    const map: Partial<Record<GenerationStepId, number>> = {};
    if (tempPreset === 'genre') return map;
    const temps = TEMP_PRESETS[tempPreset].temps;
    for (const step of orderedSteps) {
      const value = temps[STEP_TO_DEFAULT_AGENT[step]];
      if (value !== undefined) map[step] = value;
    }
    return map;
  }, [tempPreset, orderedSteps]);

  /**
   * Канал прогона книги: внешний, если ни один выбранный этап не идёт в API.
   * По нему `finishWizard` решает, можно ли стартовать без ключа.
   */
  const generationChannel: 'api' | 'external' = orderedSteps.every(
    step => stageModes[step] === 'external' || (stageModes[step] === 'auto' && !hasKeyForProvider(defaultProvider))
  )
    ? 'external'
    : 'api';

  /** Завершение мастера: сценарий целиком живёт в `finishWizard`. */
  const handleFinish = async () => {
    const selfMode = authorOnly || mode === DEFAULT_WIZARD_MODE;
    // Сырой замысел без разбора не уходит в книгу: структура из него не
    // соберётся, и автор получит пустую книгу при непустом поле. Спрашиваем —
    // вернуться и разобрать или создать без замысла.
    if (!selfMode && briefRaw.trim() && !briefForSave) {
      const confirmed = await askConfirm({
        title: 'Замысел не разобран',
        description:
          'Текст замысла есть, но структура из него не собрана — в книгу он не попадёт. Вернитесь и нажмите «Разобрать» или создайте книгу без замысла.',
        confirmLabel: 'Создать без замысла',
      });
      if (!confirmed) return;
    }
    // Красная зона входа: бриф есть, но механизм/правила/цена/игра пусты.
    // Не блокируем, а называем цену: архитектор заполнит пустоты клише.
    // Разбор в состоянии приходит с задержкой, поэтому и гейт, и завершение
    // читают один и тот же живой разбор (`briefForSave`), а не прошлый бриф.
    const briefForGate = selfMode ? null : briefForSave;
    const missingHighLeverage = briefForGate
      ? missingHighLeverageComponents(briefForGate)
      : [];
    if (missingHighLeverage.length > 0) {
      const confirmed = await askConfirm({
        title: 'В замысле нет красной зоны',
        description: `Не хватает: ${missingHighLeverage.join(', ')}. Без них архитектор придумает механизм, цену и игру сам — обычно жанровыми клише. Создать всё равно?`,
        confirmLabel: 'Создать всё равно',
      });
      if (!confirmed) return;
    }
    cancelRequestedRef.current = false;
    setCreateCancelled(false);
    void finishWizard({
      title,
      synopsis,
      genre,
      kind,
      form,
      audience,
      selectedAuthors,
      selectedGenres,
      tone,
      creativeBrief: briefForGate,
      promptSetId: effectivePromptSet,
      orderedSteps,
      targetChapterCount,
      pauseBetweenChapters,
      chapterWordRange,
      limitChapterVolume,
      storyCount,
      chaptersPerStory,
      generateStructure: selfMode ? false : generateStructure,
      outlineMode: selfMode ? 'manual' : outlineMode,
      refineSeedWithAi: selfMode ? false : refineSeedWithAi,
      chatSeed: selfMode ? null : chatSeed,
      structureChannel,
      // Структура из чата применяется **по факту её наличия**, а не по режиму
      // шага: разобранный ответ уже получен от модели, и гейт «Структура /
      // По ходу» молча выбрасывал его. Переключение канала на API по-прежнему
      // возвращает ход модели. В авторском режиме чат-ответов не бывает.
      structureChatOutline:
        !selfMode && structureChannel === 'external' ? (structureChat?.outline ?? null) : null,
      structureChatCollection:
        !selfMode && structureChannel === 'external' ? (structureChat?.collection ?? null) : null,
      adaptPrompts: selfMode ? false : adaptPrompts,
      adapterChannel,
      adapterChatResult: selfMode ? null : adapterChatResult,
      startNow: selfMode ? false : startNow,
      estimateBook,
      draftBookId: draftBook.draftBookId,
      hasKey: selfMode ? false : hasKeyForProvider(defaultProvider),
      generationChannel: selfMode ? 'external' : generationChannel,
      isCancelled: () => cancelRequestedRef.current,
      setStep,
      setError,
      setIsCreating,
      setCreatingSubstep,
      setIsAdapting,
      setAdaptationMessage,
      setStructureTitleNote,
      runPromptAdaptation,
      buildPipeline: buildBookPipeline,
      applySettings,
      completeDraft: completeWizardDraft,
      createBook: createNewBook,
      onComplete,
      resetAll,
      close: () => onOpenChange(false),
    }).then(() => {
      // Отмена — не ошибка: шаг остаётся открытым с пометкой «остановлено».
      if (cancelRequestedRef.current) setCreateCancelled(true);
    });
  };
  const safeStep = Math.min(step, Math.max(0, flowSteps.length - 1));
  const isLast = safeStep === flowSteps.length - 1;
  // Завершить мастер можно только с названием и хотя бы одним этапом.
  const canFinish = canFinishWizard(title, orderedSteps);

  const currentStep = flowSteps[safeStep];
  const CurrentStepIcon = currentStep.icon;
  const stepDescription =
    currentStep.id === 'about'
      ? 'Название и тип книги. Остальное можно настроить позже в карточке книги.'
      : WIZARD_STEP_DESCRIPTIONS[currentStep.id as keyof typeof WIZARD_STEP_DESCRIPTIONS];

  /**
   * Манера из идеи: свой пресет в Библиотеке + сразу в стиль книги.
   *
   * Имя профиля уже приравнено к названию книги (`normalizeBookIdea`), поэтому
   * манера называется так же, как история, а не «Стиль 1».
   */
  const applyIdeaStyle = (profile: AuthorStyleProfile) => {
    const created = addPreset({
      name: profile.name,
      genre: profile.genres.primary || undefined,
      style: profile.style,
    });
    manner.applyManner(created);
    showSuccess(`Манера «${created.name}» сохранена в Библиотеке`);
  };

  // «Придумать с ИИ»: диалог сам зовёт мета-агента и нормализует ответ, а мастер
  // только принимает готовое значение по отмеченным группам.
  const applyIdea = useBookIdeaApply({
    setTitle,
    setKind,
    setSynopsis,
    setAudience,
    setStyleValue,
    setTargetChapterCount,
    setChapterWordRange: next => {
      setChapterWordRange(next);
      setLimitChapterVolume(true);
    },
    setStep,
    setBriefRaw,
    setCreativeBrief,
    setBriefFromIdea,
    applyStyle: applyIdeaStyle,
  });

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={handleClose}
        header={
          <WizardHeader
            kind={kind}
            form={form}
            steps={flowSteps}
            step={safeStep}
            onSelectStep={setStep}
            disabled={isCreating}
            onOpenBookIdea={() => setIdeaDialogOpen(true)}
            showBookIdea={!authorOnly}
            draftSavedAt={draftBook.savedAt}
            resuming={!!draftBook.draftBookId}
            staleDraft={staleDraft}
            otherDraft={draftBook.otherDraft}
            onResumeDraft={onResumeDraft}
          />
        }
        padded={false}
        size="4xl"
        bodyClassName="px-4 py-5 sm:px-6"
        bodyRef={bodyRef}
        footer={
          <WizardFooter
            step={safeStep}
            isLast={isLast}
            isCreating={isCreating}
            canProceed={canProceed()}
            canFinish={canFinish}
            kind={kind}
            form={form}
            resuming={!!draftBook.draftBookId}
            onBack={() => setStep(s => Math.max(0, s - 1))}
            onNext={() =>
              canProceed() && setStep(s => Math.min(flowSteps.length - 1, s + 1))
            }
            onFinish={() => {
              void handleFinish();
            }}
          />
        }
      >
        {/* Крестик очищает форму, но не черновик в Библиотеке. Предсказуемый
            возврат предлагается сразу при повторном входе, а не только ссылкой
            в шапке — автор не должен помнить, где лежит его работа. */}
        {!resumeBookId && !draftOfferDismissed && draftBook.otherDraft && (
          <div
            data-testid="wizard-draft-offer"
            className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/25 bg-primary/5 px-3 py-2 text-2xs text-zinc-700 dark:text-zinc-200"
          >
            <span className="min-w-0 flex-1">
              Незавершённая настройка «{draftBook.otherDraft.title}» сохранена в Библиотеке —
              продолжить с неё?
            </span>
            <button
              type="button"
              onClick={resumeOfferedDraft}
              data-testid="wizard-draft-offer-resume"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Продолжить
            </button>
            <button
              type="button"
              onClick={() => setDraftOfferDismissed(true)}
              data-testid="wizard-draft-offer-new"
              className="font-medium text-muted-foreground underline-offset-2 hover:underline"
            >
              Создать новую
            </button>
          </div>
        )}

        {/* Единый заголовок шага + содержимое. Смена шага — короткий fade и
            сдвиг 4px: движение объясняет, что экран сменился, и молчит, если
            у пользователя включено «меньше движения» (общее правило в
            `globals.css` гасит анимации). */}
        <div
          key={currentStep.id}
          className="animate-in space-y-4 fade-in-0 slide-in-from-bottom-1"
        >
          <WizardStepHeader
            icon={CurrentStepIcon}
            title={currentStep.title}
            description={stepDescription}
          />
          {currentStep.id === 'about' && (
            <WizardStepBookBasics
              title={title}
              setTitle={setTitle}
              form={form}
              setForm={setForm}
              synopsis={synopsis}
              setSynopsis={setSynopsis}
              selectedGenres={selectedGenres}
              onToggleGenre={manner.toggleGenre}
              allGenres={allGenres}
              popularGenres={popularGenres}
              showModeChoice={!authorOnly}
              mode={mode}
              onModeChange={next => {
                void handleModeChange(next);
              }}
              detailsOpen={detailsOpen}
              onDetailsOpenChange={setDetailsOpen}
            />
          )}
          {currentStep.id === 'idea-style' && (
            <WizardStepIdeaStyle
              title={title}
              setTitle={setTitle}
              form={form}
              setForm={setForm}
              synopsis={synopsis}
              setSynopsis={setSynopsis}
              audience={audience}
              setAudience={setAudience}
              manner={manner}
              allGenres={allGenres}
              popularGenres={popularGenres}
              onOpenCustomStyle={authorOnly ? () => {} : () => setCustomStyleOpen(true)}
              promptSetId={effectivePromptSet}
              onSelectPromptSet={setPromptSetOverride}
              mode={authorOnly ? DEFAULT_WIZARD_MODE : mode}
              onModeChange={next => {
                void handleModeChange(next);
              }}
            />
          )}

          {currentStep.id === 'scope' && (
            <WizardStepScope
              kind={kind}
              targetChapterCount={targetChapterCount}
              setTargetChapterCount={setTargetChapterCount}
              outlineMode={outlineMode}
              setOutlineMode={setOutlineMode}
              chapterWordRange={chapterWordRange}
              setChapterWordRange={setChapterWordRange}
              limitChapterVolume={limitChapterVolume}
              setLimitChapterVolume={setLimitChapterVolume}
              storyCount={storyCount}
              setStoryCount={setStoryCount}
              chaptersPerStory={chaptersPerStory}
              setChaptersPerStory={setChaptersPerStory}
              tokenEstimate={tokenEstimate}
              askChapterCount={
                mode === 'ai' || (mode === 'assist' && outlineMode === 'agent')
              }
            />
          )}

          {currentStep.id === 'agents' && (
            <WizardStepAgents
              settingsProvider={settingsProvider}
              settingsFallback={settingsFallback}
              defaultProvider={defaultProvider}
              setDefault={setDefault}
              fallbackProvider={fallbackProvider}
              setFallback={setFallback}
              tempPreset={tempPreset}
              setTempPreset={setTempPreset}
              activePreset={stageModePreset}
              onApplyPreset={stageEditing.applyPreset}
              pipeline={{
                book: estimateBook,
                orderedSteps,
                toggleStep,
                moveStep,
                stageModes,
                stageChats,
                onUpdateStageMode: stageEditing.updateStageMode,
                onUpdateStageChat: stageEditing.updateStageChat,
                promptSetId: effectivePromptSet,
                onApplyStageHint: stageEditing.applyStageHint,
                tokenEstimate,
                chapterWordRange,
                customStages,
                onAddCustomStage: stageEditing.addCustomStage,
                onRemoveCustomStage: stageEditing.removeCustomStage,
                onUpdateCustomStage: stageEditing.updateCustomStage,
              }}
            />
          )}

          {currentStep.id === 'launch' && (
            <WizardStepLaunch
              externalPrompt={externalPrompt}
              briefRaw={briefRaw}
              setBriefRaw={setBriefRaw}
              setCreativeBrief={setCreativeBrief}
              briefSource={briefSource}
              onBriefSourceChange={setBriefSource}
              briefLoading={briefLoading}
              briefError={briefError}
              onDevelopBrief={() => void handleDevelopBrief()}
              onGrillWithAi={handleGrillBrief}
              grillLoading={briefGrillLoading}
              grillError={briefGrillError}
              grillChatPrompt={briefGrillChatPrompt}
              onParseGrillChat={raw =>
                parseBriefGrillQuestionsOrNull(raw, doctorGaps)
              }
              briefFromIdea={briefFromIdea}
              onBriefFromIdeaChange={setBriefFromIdea}
              book={estimateBook}
              onChatSeedChange={setChatSeed}
              refineSeedWithAi={refineSeedWithAi}
              setRefineSeedWithAi={setRefineSeedWithAi}
              outlineMode={outlineMode}
              startNow={startNow}
              setStartNow={setStartNow}
              adaptPrompts={adaptPrompts}
              setAdaptPrompts={setAdaptPrompts}
              isAdapting={isAdapting}
              adaptationMessage={adaptationMessage}
              adapter={{
                book: estimateBook,
                agents: adapterAgents,
                chatResult: adapterChatResult,
                onChatResult: setAdapterChatResult,
                channel: adapterChannel,
                onChannelChange: setAdapterChannel,
              }}
              structure={{
                kind,
                storyCount,
                chaptersPerStory,
                channel: structureChannel,
                onChannelChange: setStructureChannel,
                chatResult: structureChat,
                onChatResult: setStructureChat,
              }}
              pauseBetweenChapters={pauseBetweenChapters}
              setPauseBetweenChapters={setPauseBetweenChapters}
              title={title}
              genre={genre}
              targetChapterCount={targetChapterCount}
              orderedSteps={orderedSteps}
              defaultProvider={defaultProvider}
              fallbackProvider={fallbackProvider}
              creativeBrief={creativeBrief}
              error={error}
              hasKeyForProvider={hasKeyForProvider}
              styleMannerName={manner.manner?.name ?? null}
              styleGenres={selectedGenres}
              promptSetId={effectivePromptSet}
              generationChannel={generationChannel}
              tokenEstimate={tokenEstimate}
              kind={kind}
              form={form}
              isCreating={isCreating}
              creatingSubstep={creatingSubstep}
              creatingNote={structureTitleNote}
              onCancelCreate={handleCancelCreate}
              createCancelled={createCancelled}
            />
          )}
        </div>

      </ModalShell>

      {/* «Придумать с ИИ» и манера через модель не рендерятся без ИИ: кнопок,
          которые их открывают, в этом режиме нет. */}
      {!authorOnly && (
        <>
          <BookIdeaDialog
            open={ideaDialogOpen}
            onOpenChange={setIdeaDialogOpen}
            book={estimateBook}
            knownGenres={allGenres}
            current={{ title, genres: selectedGenres, kind }}
            onApply={applyIdea}
          />

          <CustomStyleWizard
            open={customStyleOpen}
            onOpenChange={setCustomStyleOpen}
            context={{ name: title, genres: selectedGenres, genre, tone }}
            onCreated={preset => manner.applyManner(preset)}
          />
        </>
      )}
    </>
  );
};
