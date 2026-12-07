import { useCallback, useState } from 'react';
import type { Chapter } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { countLabel } from '../../utils/pluralize';
import { showActionToast, showError, showSuccess } from '../../utils/toast';

/**
 * Перенос идей и ориентиров в план главы.
 *
 * Зачем отдельный хук: три действия (в следующую главу, в текущий план, из
 * «мостика») делают одно и то же — собирают блок, зовут `appendChapterPlan`
 * (единственный путь записи плана), открывают раздел «План и ориентиры»
 * целевой главы и подтверждают результат тостом. Держать это в разметке панели
 * значило повторять одну и ту же последовательность трижды.
 *
 * Раздел открывает панель (`onReveal`) — сам хук о значках не знает.
 * `focusSignal` — счётчик для подкрутки раздела в видимую область
 * (см. `ChapterPlanEditor`).
 */
interface IdeasToPlanArgs {
  activeChapter: Chapter | null;
  nextChapter: Chapter | null;
  /** Выбранные идеи активной главы — уже очищенные от маркеров. */
  selectedIdeas: string[];
  /** Открыть раздел «План и ориентиры»: панель знает, какой значок активен. */
  onReveal?: () => void;
}

interface IdeasToPlanApi {
  /** Сигнал «показать план» для `ChapterPlanEditor`. */
  planFocusSignal: number;
  revealPlan: (chapterId: string) => void;
  carryToNextChapter: () => void;
  carryToCurrentPlan: () => void;
  /** Перенос «мостика»: итог прошлой главы + выбранные ориентиры. */
  carryBridge: (blocks: string) => void;
}

export function useIdeasToPlan({
  activeChapter,
  nextChapter,
  selectedIdeas,
  onReveal,
}: IdeasToPlanArgs): IdeasToPlanApi {
  const [planFocusSignal, setPlanFocusSignal] = useState(0);

  const revealPlan = useCallback(
    (_chapterId: string) => {
      onReveal?.();
      setPlanFocusSignal(signal => signal + 1);
    },
    [onReveal]
  );

  /** Тост подтверждает именно то, что произошло: сколько ориентиров и в какой главе. */
  const announce = useCallback(
    (chapterId: string, chapterNumber: number, count: number) => {
      showActionToast(
        `${count} ${countLabel(count, ['ориентир', 'ориентира', 'ориентиров'])} в плане главы ${chapterNumber}`,
        { actionLabel: 'Показать план', onAction: () => revealPlan(chapterId) }
      );
    },
    [revealPlan]
  );

  /**
   * Перенос в план следующей главы — **через провенанс**, а не дописыванием.
   *
   * Выбор идей живёт в главе-источнике (`Chapter.ideasInWork`, пишет
   * `recordIdeasInWork`) и приезжает планировщику блоком `[ИДЕИ В РАБОТУ]`.
   * Дописывать их ещё и в текст плана нельзя: промпт получил бы идеи дважды, а
   * инвариант прямо запрещает дописывание в `chapter.plan`.
   */
  const carryToNextChapter = useCallback(() => {
    if (!activeChapter || selectedIdeas.length === 0) return;

    const state = useBookStore.getState();
    // `null` — главу создать не удалось (книга закрыта, лимит глав). Раньше здесь
    // висел тост «Создана новая глава», то есть интерфейс врал об успехе.
    const target = nextChapter ?? state.addChapter(`Глава ${activeChapter.number + 1}`);
    if (!target) {
      showError(
        'Не удалось создать главу: проверьте, что книга открыта, и повторите перенос идей.'
      );
      return;
    }

    state.recordIdeasInWork(activeChapter.id, selectedIdeas);
    revealPlan(target.id);
    state.setActiveChapter(target.id);
    // Действие «показать план» не нужно: целевая глава уже активна, раздел открыт.
    showSuccess(
      `Передано в план главы ${target.number}: ${selectedIdeas.length} ${countLabel(
        selectedIdeas.length,
        ['идея', 'идеи', 'идей']
      )}`
    );
  }, [activeChapter, nextChapter, revealPlan, selectedIdeas]);

  const carryToCurrentPlan = useCallback(() => {
    if (!activeChapter || selectedIdeas.length === 0) return;
    const block = `Задачи в работу:\n${selectedIdeas
      .map((idea, index) => `${index + 1}. ${idea}`)
      .join('\n')}`;
    revealPlan(activeChapter.id);
    useBookStore.getState().appendChapterPlan(activeChapter.id, block);
    announce(activeChapter.id, activeChapter.number, selectedIdeas.length);
  }, [activeChapter, announce, revealPlan, selectedIdeas]);

  const carryBridge = useCallback(
    (blocks: string) => {
      if (!activeChapter || !blocks.trim()) return;
      revealPlan(activeChapter.id);
      useBookStore.getState().appendChapterPlan(activeChapter.id, blocks);
      showSuccess('Выбранные ориентиры перенесены в план главы');
    },
    [activeChapter, revealPlan]
  );

  return { planFocusSignal, revealPlan, carryToNextChapter, carryToCurrentPlan, carryBridge };
}
