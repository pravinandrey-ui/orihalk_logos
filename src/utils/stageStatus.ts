/**
 * Статус этапа пайплайна — чистый предикат по провенансу.
 *
 * Ключ статуса — `stage.agentId`, а не `kind`: «Критик», «Бета» и
 * «Непрерывность» отмечаются независимо. План, проза и «Мир» читаются из самого
 * документа (непустой план, непустой текст, `isChapterActualized`), а анализ и
 * ревизия — из `Chapter.stageMarks`, которые пишет только
 * `useBookStore.markStageDone`.
 *
 * Отметки живут в книге: «выполнено» переживает перезагрузку, переход между
 * устройствами и уезжает в бэкап вместе с произведением. Раньше они лежали в
 * памяти рабочей зоны и терялись, поэтому автор повторял уже сделанные этапы.
 */

import type { Book, Chapter, ChapterStageMarks } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import { isChapterActualized } from '../hooks/useBibleFreshness';

/** Этапы, чей результат не пишется в текст главы и отмечается в `stageMarks`. */
export type StageRunKind = keyof ChapterStageMarks;

/**
 * Отработал ли агент по **текущей версии** текста главы.
 *
 * Отметка старше последней правки текста означает, что анализ/ревизия видели
 * другой текст: показывать «выполнено» по ним нельзя — автор считал бы шаг
 * закрытым, хотя к нынешней прозе он не относится. Сравнение по времени не
 * требует миграции схемы: отметка и `contentUpdatedAt` уже лежат в главе.
 */
export function hasStageMark(
  chapter: Chapter | undefined,
  kind: StageRunKind,
  agentId: string
): boolean {
  const markedAt = chapter?.stageMarks?.[kind]?.[agentId];
  if (!markedAt) return false;
  return markedAt >= (chapter?.contentUpdatedAt ?? 0);
}

export function isStageDone(
  stage: PipelineStage,
  book: Book | null,
  chapter: Chapter | undefined
): boolean {
  if (!book) return false;
  switch (stage.kind) {
    case 'plan':
      return !!chapter?.plan?.trim();
    case 'prose':
      return !!chapter?.content?.trim();
    case 'world':
      // Пустой дифф мира — валидный успешный ответ, поэтому смотрим на провенанс.
      return isChapterActualized(book, chapter);
    case 'analysis':
    case 'revision':
      return hasStageMark(chapter, stage.kind, stage.agentId);
    default:
      return false;
  }
}
