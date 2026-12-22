import type { Book } from './book';

/** Событие временной линии произведения: что произошло и когда. */
export interface TimelineEvent {
  id: string;
  /** Дата или условное время мира: «12 марта 1927», «через два дня после пожара». */
  when: string;
  title: string;
  description?: string;
  /** Связанная глава, если событие уже показано в тексте. */
  chapterId?: string;
  /** Связанные персонажи по id (необязательно). */
  characterIds?: string[];
}

/** События книги в порядке хранения; старые книги без поля читаются как пустые. */
export function bookTimeline(book: Book | null | undefined): TimelineEvent[] {
  if (!Array.isArray(book?.timeline)) return [];
  return book.timeline.filter(
    (event): event is TimelineEvent =>
      !!event &&
      typeof event === 'object' &&
      typeof event.id === 'string' &&
      typeof event.title === 'string'
  );
}
