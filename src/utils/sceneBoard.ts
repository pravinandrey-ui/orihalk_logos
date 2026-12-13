/**
 * Доска сцен: плоский обзор карточек `Chapter.scenePlan` по всей книге.
 *
 * Это не новый источник правды и не редактор: доска читает то, что уже лежит в
 * главах, и показывает, где сцена есть, а где вместо неё только план. Правки —
 * в диалоге плана главы.
 */
import type { Book } from '../types/book';
import type { ScenePlan } from '../types/scenePlan';
import { isScenePlanReady, scenePlanFilled } from './scenePlan';

export interface SceneBoardRow {
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  plan: string;
  scene: ScenePlan | null;
  /** Есть ли у главы текст (даже без карточки). */
  hasText: boolean;
  filled: number;
  ready: boolean;
}

export interface SceneBoard {
  rows: SceneBoardRow[];
  total: number;
  withScene: number;
  ready: number;
  /** Главы с текстом, но без карточки сцены. */
  writtenWithoutScene: number;
}

export function buildSceneBoard(book: Book | null | undefined): SceneBoard {
  if (!book) return { rows: [], total: 0, withScene: 0, ready: 0, writtenWithoutScene: 0 };
  const rows: SceneBoardRow[] = book.chapters
    .slice()
    .sort((left, right) => left.number - right.number)
    .map(chapter => ({
      chapterId: chapter.id,
      chapterNumber: chapter.number,
      chapterTitle: chapter.title?.trim() || `Глава ${chapter.number}`,
      plan: chapter.plan || '',
      scene: chapter.scenePlan ?? null,
      hasText: (chapter.content ?? '').trim().length > 0,
      filled: scenePlanFilled(chapter.scenePlan),
      ready: isScenePlanReady(chapter.scenePlan),
    }));

  return {
    rows,
    total: rows.length,
    withScene: rows.filter(row => row.scene !== null).length,
    ready: rows.filter(row => row.ready).length,
    writtenWithoutScene: rows.filter(row => row.scene === null && row.hasText).length,
  };
}
