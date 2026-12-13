/**
 * Блоки промптов сборника: общая рамка книги и рамка текущего рассказа.
 *
 * Сборник — не роман: рассказы не наследуют сюжет друг друга. Поэтому модель
 * получает (а) рамку сборника — тему и атмосферу, которые задают единство книги,
 * и (б) рамку рассказа — его название, тему, позицию главы внутри рассказа и
 * требование закрыть рассказ внутри его глав.
 *
 * Блоки попадают в контекст (`utils/contextBuilder`) и, следовательно, во все
 * агенты сразу — план, текст, критику, ревизию, «Мир» и непрерывность. Для книг и
 * рассказов функции возвращают пустую строку: их промпты не меняются.
 */
import type { Book } from '../../types/book';
import { bookKind } from '../../data/workTypes';
import { resolveStories, storyOfChapter, storyPosition } from '../../utils/storyStructure';

/** Общая рамка сборника: единство книги без диктата сюжета. */
export function buildCollectionFrameBlock(book: Book): string {
  if (bookKind(book) !== 'collection') return '';
  const stories = resolveStories(book);
  const canon = (book.collectionConfig?.canon || '').trim();
  const synopsis = (book.synopsis || '').trim();

  const parts: string[] = ['[РАМКА СБОРНИКА]'];
  parts.push(`Название сборника: «${book.title}». Рассказов в сборнике: ${stories.length}.`);
  if (synopsis) parts.push(`Общая идея сборника: ${synopsis}`);
  if (canon) parts.push(`Общая рамка (тема, атмосфера, тон): ${canon}`);
  parts.push(
    'Рамка задаёт единство книги, но не сюжет: каждый рассказ — отдельная законченная история со своими персонажами и событиями.'
  );
  return parts.join('\n');
}

/**
 * Рамка текущего рассказа: название, тема, позиция главы и правила закрытого
 * финала. Последняя глава рассказа обязана закрыть его конфликт — крючков на
 * следующий рассказ не остаётся.
 */
export function buildStoryFrameBlock(book: Book, chapterNumber: number): string {
  if (bookKind(book) !== 'collection') return '';
  const story = storyOfChapter(book, chapterNumber);
  if (!story) return '';
  const position = storyPosition(book, chapterNumber);

  const parts: string[] = ['[РАССКАЗ]'];
  parts.push(`Рассказ: «${story.title}».`);
  if (story.theme?.trim()) parts.push(`Тема рассказа: ${story.theme.trim()}`);
  if (position) {
    parts.push(
      `Глава ${position.chapterIndex} из ${position.chapterCount} внутри рассказа ${position.storyIndex} из ${position.storyCount}.`
    );
    if (position.chapterIndex === position.chapterCount) {
      parts.push(
        'Это последняя глава рассказа: она обязана закрыть его конфликт. Развязка происходит здесь — читатель должен увидеть завершённую историю, а не обещание продолжения.'
      );
    } else {
      parts.push(
        'Рассказ должен быть закончен внутри своих глав: веди конфликт к развязке, не оставляй крючков на следующий рассказ.'
      );
    }
  }

  const others = resolveStories(book)
    .filter(other => other.id !== story.id)
    .map(other => `«${other.title}»`);
  if (others.length > 0) {
    parts.push(
      `Другие рассказы сборника (только названия — их события не связаны с этим текстом): ${others.join(', ')}.`
    );
  }
  parts.push(
    'Не ссылайся на события и персонажей других рассказов и не анонсируй следующие: каждый рассказ читается отдельно.'
  );
  return parts.join('\n');
}
