/**
 * «Глава написана» — не «в главе есть текст», а «глава пройдена целиком».
 *
 * Разница видна на книге, где проза написана, а анализ и ревизия ещё не
 * запускались: карточка показывала «написано 12 из 12», хотя половина шагов
 * каждой главы не сделана. Поэтому счётчик считается по провенансу — тому же
 * `isStageDone`, что и полоса этапов (`utils/stageStatus.ts`).
 *
 * Мягкий фолбэк для старых книг: у рукописей, написанных до появления
 * `Chapter.stageMarks`, отметок анализа и ревизии нет вообще. Строгий счётчик
 * показал бы 0 и обнулил прогресс автора, поэтому у книги без единой отметки эти
 * два этапа не требуются. Как только прогон отметил хотя бы одну главу, счётчик
 * становится строгим для всей книги. План прощается тоже: его у такой книги нет
 * по построению (импортированная рукопись приходит с `plan: ''`), проза следует
 * из `hasText`, а «Мир» проверяется всегда — это провенанс самого текста.
 *
 * Модуль чистый: без React и без записи. Прежняя мера («текст есть») осталась
 * `countWrittenChapters` в `utils/chapterVolume.ts` — на ней держатся
 * плейсхолдеры промптов (`{{chaptersToFinale}}`) и distance до финала.
 */
import type { Book, Chapter } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import { resolveRunStages } from './pipelineResolve';
import { isStageDone } from './stageStatus';
import { isMainlineChapter } from './narrativeGraph';

interface ChapterProgress {
  /** Есть непустой текст. */
  hasText: boolean;
  /** Сколько этапов прогона книги закрыто по этой главе. */
  doneStages: number;
  /** Сколько этапов в прогоне книги. */
  totalStages: number;
  /** Написана: текст есть и все этапы закрыты (или книга без провенанса). */
  complete: boolean;
  /** Книга без провенанса: глава засчитана по тексту. */
  legacy: boolean;
}

/** Есть ли в книге хоть одна отметка этапа (иначе провенанса не существует). */
export function hasAnyStageMarks(book: Book | null | undefined): boolean {
  if (!book?.chapters?.length) return false;
  return book.chapters.some(chapter => {
    const marks = chapter.stageMarks;
    if (!marks) return false;
    return Object.values(marks).some(
      group => !!group && Object.keys(group as Record<string, unknown>).length > 0
    );
  });
}

function computeProgress(
  book: Book,
  chapter: Chapter,
  stages: PipelineStage[],
  legacy: boolean
): ChapterProgress {
  const hasText = (chapter.content || '').trim().length > 0;
  const doneStages = stages.filter(stage => isStageDone(stage, book, chapter)).length;
  // Мягкий фолбэк для книги без единой отметки. Анализ и ревизия появились
  // вместе с `stageMarks`, а план — факт планировщика, а не рукописи: у
  // импортированной книги он пуст по построению. Требование «Мира» остаётся
  // всегда: это провенанс самого текста, и глава, чей текст новее Библии, не
  // написана, даже если отметок ещё нет. Проза следует из `hasText`.
  const requiredStages = legacy ? stages.filter(stage => stage.kind === 'world') : stages;
  const requiredDone = requiredStages.every(stage => isStageDone(stage, book, chapter));
  return {
    hasText,
    doneStages,
    totalStages: stages.length,
    complete: hasText && requiredDone,
    legacy,
  };
}

/** Прогресс одной главы. Никогда не бросает. */
export function chapterProgress(
  book: Book | null | undefined,
  chapter: Chapter | null | undefined
): ChapterProgress {
  if (!book || !chapter) {
    return { hasText: false, doneStages: 0, totalStages: 0, complete: false, legacy: false };
  }
  return computeProgress(book, chapter, resolveRunStages(book), !hasAnyStageMarks(book));
}

/**
 * Сколько глав **основной линии** написано целиком. Варианты не считаются — так
 * же, как в `countWrittenChapters`: иначе автор, отводящий ветки, «закрывал» бы
 * книгу, не двигая основную линию.
 */
export function countCompletedChapters(book: Book | null | undefined): number {
  if (!book?.chapters?.length) return 0;
  const stages = resolveRunStages(book);
  const legacy = !hasAnyStageMarks(book);
  return book.chapters.filter(
    chapter => isMainlineChapter(chapter) && computeProgress(book, chapter, stages, legacy).complete
  ).length;
}
