/**
 * Черновик мастера настройки книги.
 *
 * Мастер перестал быть «одноразовой формой»: незавершённая настройка живёт в
 * книге-черновике (`Book.wizardDraft`) и переживает закрытие вкладки. Это
 * **данные, а не разметка**: шаг и значимые поля сохраняются как есть, поэтому
 * «Продолжить настройку» восстанавливает мастер на том же месте.
 *
 * Тип живёт в слое типов (а не в мастере), потому что на него ссылается домен
 * книги (`Book.wizardDraft`) и индекс списка книг. Миграции нет: поле
 * необязательное — старые книги читаются как раньше.
 */
import type {
  AuthorStyleSelection,
  BookForm,
  BookGenerationConfig,
  BookKind,
  BookStyleConfig,
  ChapterWordRange,
  GenerationStepId,
  TargetAudience,
} from './book';
import type { PipelineStage, StageMode } from './pipeline';
import type { PromptSetId } from '../agents/prompts/sets/types';
import type { CreativeBrief } from './creativeBrief';
import type { LLMProvider } from './api';

/** Режим построения плана: агент или ручной план. */
export type WizardOutlineMode = 'agent' | 'manual';

/**
 * Режим работы мастера: кто пишет текст главы.
 *
 * Объявлен здесь, а не рядом с плиткой мастера, потому что черновик книги —
 * доменные данные, а слой типов не должен зависеть от компонентов.
 */
export type WizardDraftMode = 'ai' | 'assist' | 'self';

/** Температурный профиль агентов мастера («По жанру» — дефолты набора). */
export type WizardTempPreset = 'genre' | 'precise' | 'balanced' | 'creative';

/**
 * Пресет режимов этапов («Экономный» / «Бесплатный» / «Премиум» / «Свой»).
 *
 * Объявлен здесь, потому что черновик книги — доменные данные, а слой типов не
 * должен зависеть от компонентов. `setupWizardConfig` берёт это имя как своё:
 * `StageModePresetId` — синоним, а не второй набор значений.
 */
export type WizardStageModePreset = 'economy' | 'free' | 'premium' | 'custom';

/**
 * Значимые поля мастера. Здесь только то, что имеет смысл восстанавливать:
 * служебные переключатели каналов и подшаги создания живут в сессии.
 */
export interface WizardDraftFields {
  title: string;
  synopsis: string;
  kind: BookKind;
  /** Авторский тип (роман/повесть/…); в старых черновиках выводится из kind. */
  form?: BookForm;
  audience: TargetAudience;
  /** Стиль книги: жанры, одна манера (`selectedAuthors[0]` со снимком) и тон. */
  style: {
    selectedGenres: string[];
    selectedAuthors: AuthorStyleSelection[];
    customToneInstructions: string;
  };
  /** Сырой ответ чата по замыслу — восстанавливается вместе с разбором. */
  briefRaw: string;
  creativeBrief: CreativeBrief | null;
  targetChapterCount: number;
  outlineMode: WizardOutlineMode;
  storyCount: number;
  chaptersPerStory: number;
  chapterWordRange: ChapterWordRange;
  /** Ограничивать ли объём главы заданным диапазоном. */
  limitChapterVolume?: boolean;
  defaultProvider: LLMProvider;
  fallbackProvider: LLMProvider | 'none';
  tempPreset: WizardTempPreset;
  /**
   * Режим работы («ИИ пишет» / «Помощники» / «Я пишу сам»). Аддитивное поле
   * схемы v2: в черновиках v1 его нет, поэтому черновик v1 и не читается.
   */
  mode?: WizardDraftMode;
  steps: GenerationStepId[];
  pauseBetweenChapters: boolean;
  generateStructure: boolean;
  startNow: boolean;
  adaptPrompts: boolean;
  refineSeedWithAi: boolean;
  /**
   * Переопределение набора промптов (v3).
   *
   * `null` — набор выводится из жанра. Поле значимо: без него возврат в
   * настройку терял ручной выбор набора, и книга молча шла на жанровом.
   */
  promptSetOverride: PromptSetId | null;
  /** Свои агенты в пайплайне главы (v3): иначе они пропадали при возврате. */
  customStages: PipelineStage[];
  /** Режим каждого этапа (v3): API, внешний чат или авто. */
  stageModes: Record<GenerationStepId, StageMode>;
  /** Пресет режимов этапов (v3): «Свой» после любой ручной правки. */
  stageModePreset: WizardStageModePreset;
}

/** Финальные настройки книги при завершении мастера поверх черновика. */
export interface WizardDraftSetup {
  title: string;
  genre: string;
  synopsis: string;
  kind: BookKind;
  /** Авторский тип (роман/повесть/…); в старых черновиках выводится из kind. */
  form?: BookForm;
  styleConfig?: BookStyleConfig;
  generationConfig?: BookGenerationConfig;
  creativeBrief?: CreativeBrief;
  targetAudience?: TargetAudience;
}

/** Черновик мастера: номер шага, момент записи и значимые поля. */
export interface WizardDraft {
  /**
   * Версия схемы черновика: будущие изменения не ломают старые записи.
   * v2 — появился `mode`; v3 — набор промптов, свои агенты и режимы этапов.
   * Черновики прежних версий не восстанавливаются (правило проекта: архивных
   * миграций нет, несовпавшая версия просто игнорируется).
   */
  version: 3;
  /** Шаг, на котором автор остановился (0-based). */
  step: number;
  /** Когда черновик записан (мс) — тихая строка в шапке мастера. */
  savedAt: number;
  fields: WizardDraftFields;
}
