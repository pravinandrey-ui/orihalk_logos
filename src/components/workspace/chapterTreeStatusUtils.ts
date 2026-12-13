import type { Book, Chapter } from '../../types/book';
import { isChapterActualized } from '../../hooks/useBibleFreshness';
import { isAssistantBook } from '../../utils/pipelineResolve';

/**
 * Статусы глав: метаданные и вычисление статуса.
 *
 * Вынесено из `chapterTreeStatus.tsx`: компонентный файл экспортирует только
 * компоненты (`react-refresh/only-export-components`). Значения нужны полному
 * дереву (`ChapterTreeSidebar`), свёрнутому рейлу (`ChapterTreeRail`) и самому
 * бейджу статуса.
 */

export type ChapterStatus = 'draft' | 'in_progress' | 'done';

interface StatusMeta {
  label: string;
  dot: string;
  badge: string;
}

export const STATUS_META: Record<ChapterStatus, StatusMeta> = {
  draft: {
    label: 'Черновик',
    dot: 'bg-zinc-400',
    badge: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-muted-foreground',
  },
  in_progress: {
    label: 'В процессе',
    dot: 'bg-warning',
    badge: 'bg-warning/10 text-warning dark:bg-warning/15 dark:text-warning',
  },
  done: {
    label: 'Готово',
    dot: 'bg-success',
    badge: 'bg-success/10 text-success dark:bg-success/15 dark:text-success',
  },
};

/**
 * Подсказка статуса — двумя фактами, потому что «Готово» значит разное.
 *
 * В обычном контуре «Готово» = «текст есть и вклад главы учтён в Библии», а в
 * контуре «Я пишу сам» — «текст есть, мир обновляют по решению автора». Одна
 * строка на оба случая врала бы в одном из них (и спорила бы с отметкой
 * `worldPending` в том же тултипе), поэтому подсказка собирается здесь, а не
 * живёт константой в `STATUS_META`.
 */
export function statusHint(status: ChapterStatus, worldPending = false): string {
  if (status === 'draft') return 'Текст ещё не написан — доступен только план главы';
  if (status === 'in_progress') return 'Текст готов, но Библия мира по этой главе ещё не обновлена';
  return worldPending
    ? 'Текст написан. Мир по этой главе не обновлён — запустите этап «Мир», когда текст готов.'
    : 'Текст написан, вклад главы учтён в Библии';
}

/** Статус главы вместе с отдельной отметкой «мир по этой главе не учтён». */
export interface ChapterStatusInfo {
  status: ChapterStatus;
  /**
   * Текст есть, а вклад главы в Библию ещё не учтён — **отметка, а не статус**.
   *
   * Имеет смысл только в контуре «Я пишу сам»: там «Мир» — помощник, которого
   * зовут по решению автора, поэтому свежесть Библии не может быть состоянием
   * главы. В остальных контурах незакрытый «Мир» — это незавершённый этап, и он
   * остаётся статусом `in_progress` (провенанс шага, `chapterProgress`).
   */
  worldPending: boolean;
}

/**
 * Статус главы: «Готово» — не про число изменений мира, а про провенанс Библии.
 * Пустой дифф Хранителя мира — валидный ответ («изменений нет»), поэтому
 * `entitiesChanged.length` оставлял такую главу навсегда «в процессе».
 *
 * В контуре «Я пишу сам» критерий другой, и это не поблажка: текст пишет автор,
 * поэтому «Готово» = «текст есть», а отставшая Библия едет отдельной отметкой
 * `worldPending`. Прежнее правило делало каждую написанную главу вечной задачей —
 * ровно то, что автор ручного контура и не собирался решать.
 */
export function getChapterStatus(chapter: Chapter, book: Book): ChapterStatusInfo {
  if (!chapter.content?.trim()) return { status: 'draft', worldPending: false };

  if (isAssistantBook(book)) {
    return { status: 'done', worldPending: !isChapterActualized(book, chapter) };
  }

  return {
    status: isChapterActualized(book, chapter) ? 'done' : 'in_progress',
    worldPending: false,
  };
}
