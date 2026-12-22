/**
 * Завершение мастера: структура → адаптация промптов → книга → пайплайн.
 *
 * Вынесено из `SetupWizard.tsx`: это единственный длинный сценарий мастера, и он
 * не про разметку. Порядок шагов здесь — часть контракта (структура собирается до
 * создания книги, чтобы при ошибке не появилась «пустая» книга), поэтому
 * последовательность живёт в одном месте, а не раскидана по обработчикам.
 *
 * Мягкая отмена (`isCancelled`) проверяется только между подшагами: запрос к
 * модели не обрывается на середине, иначе книга осталась бы без структуры.
 */
import type {
  AuthorStyleSelection,
  Book,
  BookForm,
  BookGenerationConfig,
  BookKind,
  BookStyleConfig,
  ChapterWordRange,
  GenerationStepId,
  TargetAudience,
} from '../../../types/book';
import type { CreativeBrief } from '../../../types/creativeBrief';
import type { Pipeline } from '../../../types/pipeline';
import { DEFAULT_PIPELINE } from '../../../types/pipeline';
import type { BriefSeed } from '../../../utils/briefSeed';
import type { CollectionStoryOutline } from '../../../agents/collectionOutlineSchema';
import type { PromptAdapterResult } from '../../workspace/PromptAdapterDiff';
import { useBookStore } from '../../../stores/useBookStore';
import { usePipelineStore } from '../../../stores/usePipelineStore';
import { hasBookPipelineChanges } from '../../../utils/bookPipeline';
import { workTypeProfile } from '../../../data/workTypes';
import type { PromptSetId } from '../../../agents/prompts/sets/types';
import { canAdaptPrompts } from '../../../agents/runner';
import { errorMessage } from '../../../utils/jsonValue';

import { buildWizardStructure } from './buildWizardStructure';

/** Настройки, которые мастер передаёт в новую книгу. */
interface WizardFinishSetup {
  title: string;
  genre: string;
  synopsis: string;
  kind: BookKind;
  form: BookForm;
  styleConfig: BookStyleConfig;
  generationConfig: BookGenerationConfig;
  creativeBrief?: CreativeBrief;
  targetAudience?: TargetAudience;
}

interface WizardFinishContext {
  /** Значения формы. */
  title: string;
  synopsis: string;
  genre: string;
  kind: BookKind;
  form: BookForm;
  audience: TargetAudience;
  selectedAuthors: AuthorStyleSelection[];
  selectedGenres: string[];
  tone: string;
  creativeBrief: CreativeBrief | null;
  /**
   * Набор промптов новой книги. Мастер определяет его по жанру (у сборника —
   * по типу) и записывает в книгу: чтение не выводит набор из жанра заново,
   * иначе старые книги молча меняли бы промпты.
   */
  promptSetId: PromptSetId;
  orderedSteps: GenerationStepId[];
  targetChapterCount: number;
  pauseBetweenChapters: boolean;
  chapterWordRange: ChapterWordRange;
  limitChapterVolume: boolean;
  storyCount: number;
  chaptersPerStory: number;
  generateStructure: boolean;
  outlineMode: 'agent' | 'manual';
  refineSeedWithAi: boolean;
  chatSeed: BriefSeed | null;
  /** Канал «Архитектора» и разобранная в чате структура (книга или рассказы). */
  structureChannel: 'api' | 'external';
  structureChatOutline: { title: string; plan: string }[] | null;
  structureChatCollection: CollectionStoryOutline[] | null;
  adaptPrompts: boolean;
  adapterChannel: 'api' | 'external';
  adapterChatResult: PromptAdapterResult | null;
  startNow: boolean;

  /** Окружение. */
  /** Книга-заготовка: из неё считаются вызовы и собираются промпты. */
  estimateBook: Book;
  /** id книги-черновика, если мастер открыт по «Продолжить настройку». */
  draftBookId: string | null;
  hasKey: boolean;
  /** Канал прогона книги: при внешнем ключ не нужен, чтобы стартовать. */
  generationChannel: 'api' | 'external';
  isCancelled: () => boolean;

  /** Состояние мастера. */
  setStep: (step: number) => void;
  setError: (message: string | null) => void;
  setIsCreating: (value: boolean) => void;
  setCreatingSubstep: (label: string | null) => void;
  setIsAdapting: (value: boolean) => void;
  setAdaptationMessage: (message: string | null) => void;
  setStructureTitleNote: (note: string | null) => void;

  /** Действия. */
  runPromptAdaptation: () => Promise<PromptAdapterResult>;
  buildPipeline: (
    adaptedPrompts: PromptAdapterResult,
    steps?: GenerationStepId[]
  ) => Pipeline;
  applySettings: () => void;
  completeDraft: (id: string, setup: WizardFinishSetup) => Book | null;
  createBook: (
    title: string,
    genre: string,
    synopsis: string,
    style: BookStyleConfig,
    generation: BookGenerationConfig,
    brief?: CreativeBrief,
    audience?: TargetAudience,
    kind?: BookKind,
    options?: { form?: BookForm; blankChapter?: boolean }
  ) => Book;
  onComplete: (book: Book, options: { startGeneration: boolean }) => void;
  resetAll: () => void;
  close: () => void;
}

/** Аудитория сохраняется только при заполненном поле — иначе книги не меняются. */
function resolveAudience(audience: TargetAudience): TargetAudience | undefined {
  const expectation = audience.readerExpectation?.trim();
  const warnings = (audience.contentWarnings || []).filter(Boolean);
  if (!audience.age && !expectation && warnings.length === 0) return undefined;
  return {
    ...(audience.age ? { age: audience.age } : {}),
    ...(expectation ? { readerExpectation: expectation } : {}),
    ...(warnings.length > 0 ? { contentWarnings: warnings } : {}),
  };
}

export async function finishWizard(ctx: WizardFinishContext): Promise<void> {
  // Название необязательно: пустое поле получает нейтральное имя, которое
  // автор может изменить позже. Пустой набор этапов — ручное письмо; чтобы
  // книга не осталась без обязательного этапа «Мир», подставляем его молча.
  const stepsForBook: GenerationStepId[] =
    ctx.orderedSteps.length > 0 ? ctx.orderedSteps : ['world'];
  ctx.setError(null);
  ctx.setIsCreating(true);
  ctx.setCreatingSubstep('Подготовка…');

  const audienceToSave = resolveAudience(ctx.audience);
  const styleConfig: BookStyleConfig = {
    selectedAuthors: ctx.selectedAuthors,
    selectedGenres: ctx.selectedGenres,
    customToneInstructions: ctx.tone.trim() || undefined,
  };
  // Предел глав и умолчания берутся из профиля типа: новый тип приносит свои.
  const profile = workTypeProfile(ctx.kind);
  const generationConfig: BookGenerationConfig = {
    steps: stepsForBook,
    targetChapterCount: Math.max(1, Math.min(profile.perKindLimits.maxChapters, ctx.targetChapterCount)),
    pauseBetweenChapters: ctx.pauseBetweenChapters,
    ...(ctx.limitChapterVolume ? { chapterWordRange: ctx.chapterWordRange } : {}),
    // Сборник стартует на своём пресете: рассказ короче книги, полный контур книги
    // здесь не нужен.
    ...(ctx.kind === 'collection' ? { pipelineId: profile.defaultPipelineId } : {}),
  };

  try {
    // Структура собирается до создания книги: при ошибке пользователь не получит
    // «пустую» книгу. Вся логика — в `buildWizardStructure`.
    let structure;
    try {
      structure = await buildWizardStructure({
        kind: ctx.kind,
        title: ctx.title,
        genre: ctx.genre,
        synopsis: ctx.synopsis,
        creativeBrief: ctx.creativeBrief,
        targetAudience: audienceToSave,
        targetChapterCount: generationConfig.targetChapterCount,
        storyCount: ctx.storyCount,
        chaptersPerStory: ctx.chaptersPerStory,
        generateStructure: ctx.generateStructure,
        outlineMode: ctx.outlineMode,
        refineSeedWithAi: ctx.refineSeedWithAi,
        chatSeed: ctx.chatSeed,
        structureChannel: ctx.structureChannel,
        chatOutline: ctx.structureChatOutline,
        chatCollectionOutline: ctx.structureChatCollection,
        hasKey: ctx.hasKey,
        onSubstep: ctx.setCreatingSubstep,
        isCancelled: ctx.isCancelled,
      });
    } catch (e: unknown) {
      // Отмена обрывает живой запрос — это не ошибка сборки структуры.
      if (ctx.isCancelled()) return;
      ctx.setError(errorMessage(e, 'Не удалось собрать структуру книги'));
      return;
    }
    if (structure.cancelled) return;
    ctx.setStructureTitleNote(structure.titleNote);

    // Адаптация промптов под книгу — до создания пайплайна и до первой генерации.
    let adaptedPrompts: PromptAdapterResult = {};
    if (ctx.adaptPrompts && ctx.adapterChannel === 'external' && ctx.adapterChatResult) {
      // Ответ чата уже разобран теми же схемами: второй запрос через API не нужен.
      adaptedPrompts = ctx.adapterChatResult;
      ctx.setAdaptationMessage(
        `Промптов адаптировано: ${Object.keys(adaptedPrompts).length}. Промпты сохранены в книге.`
      );
    } else if (ctx.adaptPrompts && ctx.adapterChannel === 'external') {
      // Выбран бесплатный чат, но ответа нет: в API молча не проваливаемся.
      ctx.setAdaptationMessage(
        'Ответ из чата не вставлен — книга создаётся с прежними промптами. Вернитесь на шаг «Запуск», чтобы вставить ответ.'
      );
    } else if (ctx.adaptPrompts && canAdaptPrompts(ctx.estimateBook) && ctx.hasKey) {
      ctx.setCreatingSubstep('Адаптация промптов…');
      ctx.setIsAdapting(true);
      ctx.setAdaptationMessage(null);
      try {
        adaptedPrompts = await ctx.runPromptAdaptation();
        ctx.setAdaptationMessage(
          `Промптов адаптировано: ${Object.keys(adaptedPrompts).length}. Промпты сохранены в книге.`
        );
      } catch (e: unknown) {
        // Отмена — не ошибка адаптации: мастер остаётся на шаге «Запуск».
        if (ctx.isCancelled()) return;
        ctx.setError(
          `Не удалось адаптировать промпты: ${errorMessage(e, 'ошибка')}. Снимите галочку, чтобы создать книгу с прежними промптами.`
        );
        return;
      } finally {
        ctx.setIsAdapting(false);
      }
      if (ctx.isCancelled()) return;
    }

    ctx.setCreatingSubstep('Создание книги…');
    const setup: WizardFinishSetup = {
      title: ctx.title.trim() || 'Новая книга',
      genre: ctx.genre.trim() || 'Художественная литература',
      synopsis: ctx.synopsis.trim(),
      kind: ctx.kind,
      form: ctx.form,
      styleConfig,
      generationConfig,
      creativeBrief: ctx.creativeBrief || undefined,
      targetAudience: audienceToSave,
    };
    // Завершение поверх черновика переиспользует ту же книгу: метка «Мастер не
    // завершён» снимается, вторая книга не появляется. Черновика уже нет
    // (удалён) — создаём обычным путём.
    const book =
      (ctx.draftBookId ? ctx.completeDraft(ctx.draftBookId, setup) : null) ??
      ctx.createBook(
        setup.title,
        setup.genre,
        setup.synopsis,
        styleConfig,
        generationConfig,
        setup.creativeBrief,
        audienceToSave,
        ctx.kind,
        { form: setup.form }
      );
    ctx.applySettings();

    // Набор промптов — запись в книгу при создании. «Базовый» не пишем: поле
    // отсутствует — значит базовый, и лишняя запись не нужна.
    if (ctx.kind !== 'collection' && ctx.promptSetId !== 'base') {
      useBookStore.getState().setBookPromptSet(ctx.promptSetId);
    }

    if (structure.collectionOutline) {
      // Рассказы заменяют каркас «Пролога»: каждая глава получает `storyId`.
      useBookStore.getState().applyCollectionOutline(structure.collectionOutline);
    }
    // Порядок важен: сначала сущности и линии из брифа, затем названия от
    // «Архитектора». Сид без глав (`chapters: false`) не перетирает их болванками.
    const hasOutline = (structure.outline?.length ?? 0) > 0;
    if (structure.briefSeed && ctx.kind !== 'collection') {
      useBookStore.getState().applyBriefSeed(structure.briefSeed, {
        llmRefined: structure.briefSeedRefined,
        chapters: !hasOutline,
      });
    }
    if (hasOutline && structure.outline && ctx.kind !== 'collection') {
      useBookStore
        .getState()
        .applyBookOutline(structure.outline, structure.acts ?? undefined);
    }

    // Пайплайн книги нужен только при реальных отличиях от глобального пресета
    // (режимы и чаты этапов, свои агенты, адаптированные промпты). Иначе книга
    // остаётся на глобальном пресете — так конструктор пайплайнов сохраняет
    // возможность выбирать и править пресеты.
    const bookPipeline = ctx.buildPipeline(adaptedPrompts, stepsForBook);
    // Сравнивать надо с тем пресетом, который книга реально унаследует, а не с
    // встроенным: иначе собранные в мастере три этапа совпадали бы с дефолтом,
    // не сохранялись, и книга молча шла по глобальному пресету из восьми.
    const pipelineStore = usePipelineStore.getState();
    const inheritedPreset =
      pipelineStore.getPipeline(pipelineStore.activePresetId) ?? DEFAULT_PIPELINE;
    useBookStore
      .getState()
      .setBookPipeline(
        hasBookPipelineChanges(bookPipeline.stages, inheritedPreset) ? bookPipeline : undefined
      );

    // Внешний прогон идёт без ключа: промпты готовятся для чата, ответ вставляет
    // автор. При API-канале поведение прежнее — нужен настроенный ключ.
    const startGeneration = ctx.startNow && (ctx.hasKey || ctx.generationChannel === 'external');
    ctx.onComplete(book, { startGeneration });
    ctx.resetAll();
    ctx.close();
  } finally {
    ctx.setIsCreating(false);
    ctx.setCreatingSubstep(null);
  }
}
