import type { Book, Chapter } from '../types/book';
import { resolveStories } from './storyStructure';

/**
 * Группы глав для выгрузки рукописи.
 *
 * Сборник выгружается рассказами: у каждого свой заголовок и свои главы.
 * Книга и рассказ дают одну плоскую группу без заголовка — их выгрузка
 * остаётся прежней. Модуль чистый: им пользуются TXT, Markdown, HTML, FB2
 * и EPUB, поэтому заголовок рассказа считается в одном месте.
 */
interface StoryExportGroup {
  /** Заголовок рассказа; пустая строка — плоская структура без группы. */
  title: string;
  chapters: Chapter[];
}

/**
 * Заголовок рассказа в выгрузке: «Рассказ 2. Тихий омут». Если название уже
 * начинается со слова «Рассказ» (фолбэк «Рассказ N»), номер не дублируется.
 */
export function storyExportTitle(title: string, index: number): string {
  const trimmed = title.trim();
  const numbered = `Рассказ ${index + 1}`;
  if (!trimmed) return numbered;
  // Граница слова — `(?![\p{L}\p{N}])`, а не `\b`: в JavaScript `\w` — латиница,
  // поэтому после «Рассказ» граница не срабатывала и подпись дублировалась
  // («Рассказ 2. Рассказ 2»).
  return /^рассказ(?![\p{L}\p{N}])/iu.test(trimmed) ? trimmed : `${numbered}. ${trimmed}`;
}

/** Группы выгрузки: сборник — по рассказам, книга и рассказ — плоский список. */
export function exportStoryGroups(book: Book): StoryExportGroup[] {
  const stories = resolveStories(book);
  if (stories.length === 0) return [{ title: '', chapters: book.chapters }];
  return stories
    .map((story, index) => ({
      title: storyExportTitle(story.title, index),
      chapters: story.chapters,
    }))
    .filter(group => group.chapters.length > 0);
}
