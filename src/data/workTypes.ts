/**
 * Профили типов произведения — единственный реестр «новый тип = профиль».
 *
 * Тип произведения (`BookKind`) связывает в одном месте:
 *  - набор промптов (`PromptSetId`) — книга/рассказ живут в базовом наборе,
 *    сборник — в собственном;
 *  - пресеты пайплайнов и умолчание для мастера;
 *  - правила структуры (`flat` — просто главы, `stories` — главы в рассказах);
 *  - область сущностей Библии (`book` — вся книга, `story` — рассказ + общий канон);
 *  - правила финала (`book` — движок финала книги, `prompt-closed` — закрытый
 *    финал рассказа обеспечивают промпты, машинерии финала нет).
 *
 * Добавили новый тип? Добавьте профиль здесь — и `workTypes.test.ts` потребует
 * для него набор промптов, пресеты и валидные пределы.
 */
import type { Book, BookForm, BookKind, ChapterWordRange } from '../types/book';
import { normalizePromptSetId, type PromptSetId } from '../agents/prompts/sets/types';
import { promptSetForGenres } from './genreSets';
import {
  DEFAULT_COLLECTION_CHAPTER_WORD_RANGE,
  DEFAULT_COLLECTION_STORY_COUNT,
  DEFAULT_CHAPTERS_PER_STORY,
} from '../utils/collectionDefaults';
import {
  DEFAULT_CHAPTER_WORD_RANGE,
  DEFAULT_STORY_CHAPTER_COUNT,
  DEFAULT_STORY_CHAPTER_WORD_RANGE,
  STORY_CHAPTER_COUNT_MAX,
} from '../utils/chapterVolume';
import { DEFAULT_PIPELINE_ID } from '../types/pipeline';

/** Пресеты пайплайнов сборника (id объявлены в `data/pipelines.ts`). */
export const COLLECTION_PIPELINE_FULL = 'collection-full';
export const COLLECTION_PIPELINE_FAST = 'collection-fast';

/** Предел глав у книги: больше — уже не рукопись, а сериал. */
const BOOK_MAX_CHAPTERS = 100;

type WorkStructure = 'flat' | 'stories';
type EntityScope = 'book' | 'story';
export type FinaleMode = 'book' | 'prompt-closed';

interface WorkTypeProfile {
  id: BookKind;
  /** Подпись типа в сегментах и селекторах. */
  label: string;
  /** Подпись единицы группировки («рассказ») — только для `stories`. */
  unitLabel?: string;
  /** Набор промптов типа. */
  promptSetId: PromptSetId;
  structure: WorkStructure;
  entityScope: EntityScope;
  finale: FinaleMode;
  /** Пресет пайплайна по умолчанию для мастера при создании. */
  defaultPipelineId: string;
  /** «Свои» пресеты типа (универсальные доступны всегда). */
  pipelineIds: string[];
  defaults: {
    unitCount: number;
    chaptersPerUnit: number;
    chapterWordRange: ChapterWordRange;
  };
  perKindLimits: { maxChapters: number };
  /** Подписи мастера: «Название книги» / «Название сборника». */
  wizard: {
    titleLabel: string;
    synopsisLabel: string;
    /**
     * Подсказка под сегментами типа: 3–4 слова о **выбранном** типе.
     *
     * Раньше здесь стоял `titleLabel`, то есть подсказка повторяла подпись поля
     * названия («Название рассказа») и не отвечала на вопрос «чем этот тип
     * отличается». Теперь она объясняет форму произведения.
     */
    kindHint: string;
  };
}

const BOOK_PROFILE: WorkTypeProfile = {
  id: 'book',
  label: 'Книга',
  promptSetId: 'base',
  structure: 'flat',
  entityScope: 'book',
  finale: 'book',
  defaultPipelineId: DEFAULT_PIPELINE_ID,
  pipelineIds: [],
  defaults: {
    unitCount: 1,
    chaptersPerUnit: 1,
    chapterWordRange: { ...DEFAULT_CHAPTER_WORD_RANGE },
  },
  perKindLimits: { maxChapters: BOOK_MAX_CHAPTERS },
  wizard: {
    titleLabel: 'Название книги',
    synopsisLabel: 'О чём книга: идея, конфликт, герои',
    kindHint: 'Полноформатная история с арками',
  },
};

const STORY_PROFILE: WorkTypeProfile = {
  id: 'story',
  label: 'Рассказ',
  promptSetId: 'base',
  structure: 'flat',
  entityScope: 'book',
  finale: 'book',
  defaultPipelineId: DEFAULT_PIPELINE_ID,
  pipelineIds: [],
  defaults: {
    unitCount: 1,
    chaptersPerUnit: DEFAULT_STORY_CHAPTER_COUNT,
    chapterWordRange: { ...DEFAULT_STORY_CHAPTER_WORD_RANGE },
  },
  perKindLimits: { maxChapters: STORY_CHAPTER_COUNT_MAX },
  wizard: {
    titleLabel: 'Название рассказа',
    synopsisLabel: 'О чём рассказ: идея, конфликт, герой',
    kindHint: 'Одна короткая законченная история',
  },
};

const COLLECTION_PROFILE: WorkTypeProfile = {
  id: 'collection',
  label: 'Сборник рассказов',
  unitLabel: 'рассказ',
  promptSetId: 'collection',
  structure: 'stories',
  entityScope: 'story',
  finale: 'prompt-closed',
  defaultPipelineId: COLLECTION_PIPELINE_FULL,
  pipelineIds: [COLLECTION_PIPELINE_FULL, COLLECTION_PIPELINE_FAST],
  defaults: {
    unitCount: DEFAULT_COLLECTION_STORY_COUNT,
    chaptersPerUnit: DEFAULT_CHAPTERS_PER_STORY,
    chapterWordRange: { ...DEFAULT_COLLECTION_CHAPTER_WORD_RANGE },
  },
  perKindLimits: { maxChapters: 24 * 2 },
  wizard: {
    titleLabel: 'Название сборника',
    synopsisLabel: 'О чём сборник: общая идея, тема или атмосфера',
    kindHint: 'Цикл рассказов, общий канон',
  },
};

/** Все профили по типу. Порядок — порядок сегментов в интерфейсе. */
export const WORK_TYPE_PROFILES: Record<BookKind, WorkTypeProfile> = {
  book: BOOK_PROFILE,
  story: STORY_PROFILE,
  collection: COLLECTION_PROFILE,
};

/** Типы в порядке сегментов «Книги · Рассказы · Сборники». */
export const BOOK_KINDS: BookKind[] = ['book', 'story', 'collection'];

/** Авторские типы произведений в порядке выбора. */
export const BOOK_FORMS: BookForm[] = [
  'novel',
  'novella',
  'story',
  'collection',
  'other',
];

export const BOOK_FORM_LABELS: Record<BookForm, string> = {
  novel: 'Роман',
  novella: 'Повесть',
  story: 'Рассказ',
  collection: 'Сборник',
  other: 'Другое',
};

/** Подписи мастера для авторского типа: одна форма — один набор слов. */
export const BOOK_FORM_WIZARD: Record<
  BookForm,
  { titleLabel: string; synopsisLabel: string; kindHint: string }
> = {
  novel: {
    titleLabel: 'Название романа',
    synopsisLabel: 'О чём роман: идея, конфликт, герои',
    kindHint: 'Большая история с арками и развитием',
  },
  novella: {
    titleLabel: 'Название повести',
    synopsisLabel: 'О чём повесть: идея, конфликт, герой',
    kindHint: 'Средняя форма: одна история, несколько глав',
  },
  story: {
    titleLabel: 'Название рассказа',
    synopsisLabel: 'О чём рассказ: идея, конфликт, герой',
    kindHint: 'Одна короткая законченная история',
  },
  collection: {
    titleLabel: 'Название сборника',
    synopsisLabel: 'О чём сборник: общая идея, тема или атмосфера',
    kindHint: 'Цикл рассказов под одной обложкой',
  },
  other: {
    titleLabel: 'Название произведения',
    synopsisLabel: 'О чём произведение: идея, конфликт, герои',
    kindHint: 'Свободная форма: эссе, пьеса, необычный формат',
  },
};

/** Подписи мастера по авторскому типу книги. */
export function bookFormWizard(book: Pick<Book, 'form' | 'kind'> | null | undefined) {
  return BOOK_FORM_WIZARD[bookForm(book)];
}

/** Авторский тип для стартового технического профиля. */
export function formFromBookKind(kind: unknown): BookForm {
  const normalized = normalizeBookKind(kind);
  return normalized === 'story' ? 'story' : normalized === 'collection' ? 'collection' : 'novel';
}

/**
 * Терпимое чтение типа произведения: старые индексы и импортированные файлы
 * могут нести что угодно — неизвестное значение становится книгой.
 */
export function normalizeBookKind(value: unknown): BookKind {
  return value === 'story' || value === 'collection' ? value : 'book';
}

/** Терпимое чтение авторского типа произведения. */
export function normalizeBookForm(value: unknown): BookForm {
  return value === 'novel' ||
    value === 'novella' ||
    value === 'story' ||
    value === 'collection' ||
    value === 'other'
    ? value
    : 'novel';
}

/** Технический профиль структуры для авторского типа. */
export function formToBookKind(form: BookForm): BookKind {
  if (form === 'story') return 'story';
  if (form === 'collection') return 'collection';
  return 'book';
}

/**
 * Авторский тип книги. У старых книг поля нет — выводим из технического
 * профиля: рассказ и сборник очевидны, остальное считаем романом.
 */
export function bookForm(book: Pick<Book, 'form' | 'kind'> | null | undefined): BookForm {
  if (book?.form) return normalizeBookForm(book.form);
  const kind = normalizeBookKind(book?.kind);
  return kind === 'story' ? 'story' : kind === 'collection' ? 'collection' : 'novel';
}

export function bookFormLabel(book: Pick<Book, 'form' | 'kind'> | null | undefined): string {
  return BOOK_FORM_LABELS[bookForm(book)];
}

/** Профиль типа (никогда не бросает). */
export function workTypeProfile(kind: unknown): WorkTypeProfile {
  return WORK_TYPE_PROFILES[normalizeBookKind(kind)];
}

/** Тип книги с нормализацией. */
export function bookKind(book: Pick<Book, 'kind'> | null | undefined): BookKind {
  return normalizeBookKind(book?.kind);
}

/**
 * Источник для выбора набора промптов: книга, её тип или просто тип.
 *
 * Все поля необязательные, чтобы `{ kind: 'collection' }` оставался валидным
 * вызовом: старые места передают только тип и не должны переписываться.
 */
export interface PromptSetSource {
  kind?: BookKind;
  promptSetId?: PromptSetId;
  genre?: string;
}

/**
 * Набор промптов книги.
 *
 * Порядок решения: сборник — всегда свой набор (его тексты отвечают за
 * дисциплину рассказов); дальше — запись в книге (`promptSetId`), её ставит
 * мастер при создании и автор в «Детали → Агенты»; иначе базовый набор.
 *
 * Жанр здесь **не** пересчитывается намеренно: у книги, сохранённой до жанровых
 * наборов, поля нет, и вывод по жанру молча переключил бы её на другой текст —
 * сохранённые правки базовых промптов перестали бы применяться. Жанровая
 * рекомендация живёт отдельно (`suggestedPromptSetId`) и срабатывает только там,
 * где набор выбирают — в мастере и в строке «Набор этой книги».
 */
export function resolvePromptSetId(book: PromptSetSource | null | undefined): PromptSetId {
  const profile = workTypeProfile(book?.kind);
  if (profile.promptSetId === 'collection') return 'collection';
  return normalizePromptSetId(book?.promptSetId);
}

/**
 * Жанровая рекомендация набора: что предложить книге с таким жанром.
 *
 * Это именно подсказка, а не решение: в книгу она попадает только через
 * `setBookPromptSet` (мастер при создании либо кнопка «Сменить»).
 */
export function suggestedPromptSetId(
  book: PromptSetSource | null | undefined
): PromptSetId | undefined {
  if (workTypeProfile(book?.kind).promptSetId === 'collection') return 'collection';
  return promptSetForGenres(book?.genre ? [book.genre] : []);
}

/** Структура глав книги: плоская или сгруппированная по рассказам. */
export function isStoriesStructure(book: Pick<Book, 'kind'> | null | undefined): boolean {
  return workTypeProfile(book?.kind).structure === 'stories';
}

/** Есть ли у типа движок финала книги (у сборника его нет по решению). */
export function hasBookFinale(book: Pick<Book, 'kind'> | null | undefined): boolean {
  return workTypeProfile(book?.kind).finale === 'book';
}

/** Область сущностей Библии: у сборника — рассказ + общий канон. */
export function resolveEntityScope(book: Pick<Book, 'kind'> | null | undefined): EntityScope {
  return workTypeProfile(book?.kind).entityScope;
}
