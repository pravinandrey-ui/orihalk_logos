import React from 'react';
import type { Chapter } from '../../types/book';
import { ChapterTitleField } from './ChapterTitleField';
import { ChapterEpigraphDisplay } from './ChapterEpigraphField';

/**
 * Верх полотна текста: название главы и эпиграф.
 *
 * Два режима — одно решение:
 *  - телефон (`compact`): название уезжает вверх вместе с абзацами, потому что
 *    живёт **внутри** скроллящегося полотна, а не закреплено над ним;
 *  - планшет и компьютер: название закреплено над текстом в нескролливающейся
 *    зоне, а эпиграф идёт первым абзацем полотна (`pt-1` как часть набора).
 *
 * Вынесено из `ChapterEditor`: сам редактор держит текст и debounce, а вёрстка
 * верха полотна — отдельная забота (и отдельный бюджет файла).
 */
export const ChapterLeading: React.FC<{
  chapter: Chapter;
  /** Телефонный режим: название внутри полотна. */
  compact: boolean;
  onEditEpigraph: () => void;
}> = ({ chapter, compact, onEditEpigraph }) => {
  if (compact) {
    return (
      <div className="shrink-0 pb-1">
        <ChapterTitleField chapter={chapter} compact />
        <div aria-hidden className="mt-1 h-px w-full bg-zinc-200/80 dark:bg-zinc-800/80" />
        <ChapterEpigraphDisplay chapter={chapter} onEdit={onEditEpigraph} className="mt-2" />
      </div>
    );
  }

  // Пустой эпиграф не оставляет пустого места «под эпиграф» в полотне.
  return chapter.epigraph?.text ? (
    <ChapterEpigraphDisplay chapter={chapter} onEdit={onEditEpigraph} className="pt-1" />
  ) : null;
};
