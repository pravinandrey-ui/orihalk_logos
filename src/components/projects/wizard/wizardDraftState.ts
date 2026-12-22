/**
 * Сборка и применение полей черновика мастера — единственное место этого шва.
 *
 * Зачем отдельный файл: `SetupWizard` держит два десятка `useState`, и сборка
 * черновика была одним списком из 24 строк, а гидратация — вторым. Два списка
 * одного факта расходились молча: новое поле добавляли в один и забывали в
 * другом. Теперь «что попадает в черновик» и «куда оно возвращается» описано
 * рядом, а мастер только передаёт значения и сеттеры.
 */
import type { Dispatch, SetStateAction } from 'react';
import type {
  AuthorStyleSelection,
  BookForm,
  BookKind,
  ChapterWordRange,
  GenerationStepId,
  TargetAudience,
} from '../../../types/book';
import type { PipelineStage, StageMode } from '../../../types/pipeline';
import type { LLMProvider } from '../../../types/api';
import type { CreativeBrief } from '../../../types/creativeBrief';
import type { PromptSetId } from '../../../agents/prompts/sets/types';
import type {
  WizardDraftFields,
  WizardDraftMode,
  WizardOutlineMode,
  WizardStageModePreset,
  WizardTempPreset,
} from '../../../types/wizardDraft';
import { DEFAULT_WIZARD_MODE, stepsToMode, type WizardMode } from './wizardMode';
import { formFromBookKind } from '../../../data/workTypes';

/** Значения мастера, из которых собирается черновик. */
export interface WizardDraftSource {
  title: string;
  synopsis: string;
  kind: BookKind;
  form: BookForm;
  audience: TargetAudience;
  selectedGenres: string[];
  selectedAuthors: AuthorStyleSelection[];
  tone: string;
  briefRaw: string;
  creativeBrief: CreativeBrief | null;
  targetChapterCount: number;
  outlineMode: WizardOutlineMode;
  storyCount: number;
  chaptersPerStory: number;
  chapterWordRange: ChapterWordRange;
  limitChapterVolume: boolean;
  defaultProvider: LLMProvider;
  fallbackProvider: LLMProvider | 'none';
  tempPreset: WizardTempPreset;
  mode: WizardMode;
  /** Порядок этапов уже нормализован («Мир» последним). */
  steps: GenerationStepId[];
  pauseBetweenChapters: boolean;
  /** Производное от «Способа плана», но в черновике хранится как факт шага. */
  generateStructure: boolean;
  startNow: boolean;
  adaptPrompts: boolean;
  refineSeedWithAi: boolean;
  promptSetOverride: PromptSetId | null;
  customStages: PipelineStage[];
  stageModes: Record<GenerationStepId, StageMode>;
  stageModePreset: WizardStageModePreset;
}

/** Собрать черновик из состояния мастера. */
export function toDraftFields(source: WizardDraftSource): WizardDraftFields {
  return {
    title: source.title,
    synopsis: source.synopsis,
    kind: source.kind,
    form: source.form,
    audience: source.audience,
    style: {
      selectedGenres: source.selectedGenres,
      selectedAuthors: source.selectedAuthors,
      customToneInstructions: source.tone,
    },
    briefRaw: source.briefRaw,
    creativeBrief: source.creativeBrief,
    targetChapterCount: source.targetChapterCount,
    outlineMode: source.outlineMode,
    storyCount: source.storyCount,
    chaptersPerStory: source.chaptersPerStory,
    chapterWordRange: source.chapterWordRange,
    limitChapterVolume: source.limitChapterVolume,
    defaultProvider: source.defaultProvider,
    fallbackProvider: source.fallbackProvider,
    tempPreset: source.tempPreset,
    mode: source.mode,
    steps: source.steps,
    pauseBetweenChapters: source.pauseBetweenChapters,
    generateStructure: source.generateStructure,
    startNow: source.startNow,
    adaptPrompts: source.adaptPrompts,
    refineSeedWithAi: source.refineSeedWithAi,
    promptSetOverride: source.promptSetOverride,
    customStages: source.customStages,
    stageModes: source.stageModes,
    stageModePreset: source.stageModePreset,
  };
}

/** Сеттеры мастера, в которые возвращаются поля черновика. */
interface WizardDraftSetters {
  setTitle: Dispatch<SetStateAction<string>>;
  setSynopsis: Dispatch<SetStateAction<string>>;
  setKind: Dispatch<SetStateAction<BookKind>>;
  setForm: Dispatch<SetStateAction<BookForm>>;
  setAudience: Dispatch<SetStateAction<TargetAudience>>;
  /** Стиль приходит целиком: жанры, авторы и тон — одна комбинация. */
  setStyle: (value: {
    selectedGenres: string[];
    selectedAuthors: AuthorStyleSelection[];
    customToneInstructions: string;
  }) => void;
  setBriefRaw: Dispatch<SetStateAction<string>>;
  setCreativeBrief: Dispatch<SetStateAction<CreativeBrief | null>>;
  setTargetChapterCount: Dispatch<SetStateAction<number>>;
  setOutlineMode: Dispatch<SetStateAction<WizardOutlineMode>>;
  setStoryCount: Dispatch<SetStateAction<number>>;
  setChaptersPerStory: Dispatch<SetStateAction<number>>;
  setChapterWordRange: Dispatch<SetStateAction<ChapterWordRange>>;
  setLimitChapterVolume: Dispatch<SetStateAction<boolean>>;
  setDefaultProvider: (provider: LLMProvider) => void;
  setFallbackProvider: (provider: LLMProvider | 'none') => void;
  setTempPreset: (preset: WizardTempPreset) => void;
  setMode: (mode: WizardMode) => void;
  setSteps: Dispatch<SetStateAction<GenerationStepId[]>>;
  setPauseBetweenChapters: Dispatch<SetStateAction<boolean>>;
  setStartNow: Dispatch<SetStateAction<boolean>>;
  setAdaptPrompts: Dispatch<SetStateAction<boolean>>;
  setRefineSeedWithAi: Dispatch<SetStateAction<boolean>>;
  setPromptSetOverride: (setId: PromptSetId | null) => void;
  setCustomStages: Dispatch<SetStateAction<PipelineStage[]>>;
  setStageModes: Dispatch<SetStateAction<Record<GenerationStepId, StageMode>>>;
  setStageModePreset: (preset: WizardStageModePreset) => void;
}

/**
 * Применить поля черновика к состоянию мастера.
 *
 * `generateStructure` отдельно не возвращается: он следует за способом плана.
 * Режим восстанавливается явно, а если в черновике его нет — выводится из
 * состава этапов; незнакомый состав остаётся в авторском режиме «Я пишу сам».
 */
export function applyDraftFields(fields: WizardDraftFields, setters: WizardDraftSetters): void {
  setters.setTitle(fields.title);
  setters.setSynopsis(fields.synopsis);
  setters.setKind(fields.kind);
  setters.setForm(fields.form ?? formFromBookKind(fields.kind));
  setters.setAudience(fields.audience ?? {});
  setters.setStyle({
    selectedGenres: fields.style.selectedGenres,
    selectedAuthors: fields.style.selectedAuthors,
    customToneInstructions: fields.style.customToneInstructions,
  });
  setters.setBriefRaw(fields.briefRaw);
  setters.setCreativeBrief(fields.creativeBrief);
  setters.setTargetChapterCount(fields.targetChapterCount);
  setters.setOutlineMode(fields.outlineMode);
  setters.setStoryCount(fields.storyCount);
  setters.setChaptersPerStory(fields.chaptersPerStory);
  setters.setChapterWordRange(fields.chapterWordRange);
  setters.setLimitChapterVolume(fields.limitChapterVolume ?? false);
  setters.setDefaultProvider(fields.defaultProvider);
  setters.setFallbackProvider(fields.fallbackProvider);
  setters.setTempPreset(fields.tempPreset);
  setters.setMode(fields.mode ?? draftModeFromSteps(fields.steps));
  setters.setSteps(fields.steps);
  setters.setPauseBetweenChapters(fields.pauseBetweenChapters);
  setters.setStartNow(fields.startNow);
  setters.setAdaptPrompts(fields.adaptPrompts);
  setters.setRefineSeedWithAi(fields.refineSeedWithAi);
  setters.setPromptSetOverride(fields.promptSetOverride);
  setters.setCustomStages(fields.customStages);
  setters.setStageModes(fields.stageModes);
  setters.setStageModePreset(fields.stageModePreset);
}

/** Режим работы из состава этапов; незнакомый состав — авторский дефолт. */
function draftModeFromSteps(steps: GenerationStepId[]): WizardDraftMode {
  return stepsToMode(steps) ?? DEFAULT_WIZARD_MODE;
}
