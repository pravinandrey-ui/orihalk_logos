/**
 * Пределы и умолчания сборника рассказов — единственное место с числами.
 *
 * Сборник — книга, где главы собраны в рассказы: у рассказа есть название и
 * тема, он состоит из одной–двух глав. Числа живут в `collectionLimits.ts`
 * (модуль-лист без зависимостей), а профиль типа (`data/workTypes.ts`), мастер и
 * рабочая зона читают их отсюда: иначе предел «24 рассказа» разъехался бы между
 * валидацией и подписью в интерфейсе.
 */
import type { ChapterWordRange } from '../types/book';
import { DEFAULT_STORY_CHAPTER_WORD_RANGE } from './chapterVolume';

export {
  COLLECTION_STORY_MIN,
  COLLECTION_STORY_MAX,
  DEFAULT_COLLECTION_STORY_COUNT,
  COLLECTION_CHAPTERS_PER_STORY_MIN,
  COLLECTION_CHAPTERS_PER_STORY_MAX,
  DEFAULT_CHAPTERS_PER_STORY,
  normalizeStoryCount,
  normalizeChaptersPerStory,
  resolveChaptersPerStory,
  resolveStoryCount,
} from './collectionLimits';

/** Объём главы сборника по умолчанию — как у рассказа (короткая форма). */
export const DEFAULT_COLLECTION_CHAPTER_WORD_RANGE: ChapterWordRange = {
  ...DEFAULT_STORY_CHAPTER_WORD_RANGE,
};
