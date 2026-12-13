/**
 * Гипотетическая книга мастера — по текущим настройкам шагов.
 *
 * Нужна там, где агенту (или оценке расхода) требуется `Book`, хотя книги ещё
 * нет: «Придумать с ИИ», «Проработчик замысла», оценка стоимости главы,
 * адаптация промптов. Сборка вынесена из `SetupWizard`, чтобы мастер оставался
 * про интерфейс, а форма книги собиралась в одном месте.
 */
import type {
  AuthorStyleSelection,
  Book,
  BookKind,
  ChapterWordRange,
  GenerationStepId,
  TargetAudience,
} from '../../../types/book';
import type { CreativeBrief } from '../../../types/creativeBrief';
import type { PromptSetId } from '../../../agents/prompts/sets/types';

interface WizardEstimateStyle {
  selectedAuthors: AuthorStyleSelection[];
  selectedGenres: string[];
  customToneInstructions?: string;
}

interface WizardEstimateInput {
  kind: BookKind;
  title: string;
  genre: string;
  synopsis: string;
  style: WizardEstimateStyle;
  creativeBrief: CreativeBrief | null;
  targetAudience?: TargetAudience;
  /**
   * Набор промптов, на котором пойдёт книга. Поле обязательно: пока заготовка
   * знала только `kind`, адаптер промптов и конструктор этапов читали базовый
   * набор, хотя книга создавалась на жанровом — правки уходили не туда.
   */
  promptSetId: PromptSetId;
  steps: GenerationStepId[];
  targetChapterCount: number;
  pauseBetweenChapters: boolean;
  chapterWordRange: ChapterWordRange;
}

export function buildWizardEstimateBook(input: WizardEstimateInput): Book {
  return {
    id: 'setup-wizard-estimate',
    // Тип доезжает до промптов: иначе сборник получал бы базовый набор текстов.
    kind: input.kind,
    promptSetId: input.promptSetId,
    title: input.title.trim() || 'Новая книга',
    genre: input.genre.trim() || 'Художественная литература',
    synopsis: input.synopsis.trim(),
    styleConfig: {
      selectedAuthors: input.style.selectedAuthors,
      selectedGenres: input.style.selectedGenres,
      customToneInstructions: input.style.customToneInstructions?.trim() || undefined,
    },
    ...(input.creativeBrief ? { creativeBrief: input.creativeBrief } : {}),
    ...(input.targetAudience ? { targetAudience: input.targetAudience } : {}),
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [],
    // Без этого `{{chapterWords}}` оценивался бы по дефолту 800–1600 слов.
    generationConfig: {
      steps: input.steps,
      targetChapterCount: input.targetChapterCount,
      pauseBetweenChapters: input.pauseBetweenChapters,
      chapterWordRange: input.chapterWordRange,
    },
    createdAt: 0,
    updatedAt: 0,
  };
}
