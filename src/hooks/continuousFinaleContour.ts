/**
 * Контур финализации между главами непрерывного прогона.
 *
 * Вынесен из `useContinuousGeneration` (как `continuousRevisionStage`), чтобы хук
 * прогона оставался циклом по главам: здесь — «пора вшивать закрытия» и жёсткая
 * пауза пред-финала.
 *
 * Пауза отвечает не «дальше/стоп», а решением автора: план финала мог добавить
 * главы, и тогда прогон продолжает их в этом же прогоне (в пределах
 * `MAX_RUN_CHAPTERS`) либо останавливается.
 */
import { useBookStore } from '../stores/useBookStore';
import { pushRunEvent } from '../stores/useRunStore';
import { assessFinaleApproach } from '../utils/finaleControl';
import { hasBookFinale } from '../data/workTypes';
import { emitAppCommand } from '../utils/commandBus';
import { showActionToast } from '../utils/toast';
import { finaleStageMessage, PendingFinale, FinaleContinueChoice } from './continuousPauses';
import { MAX_RUN_CHAPTERS, capContinueChapters, planAddedChapters } from './continuousFinaleContinue';

interface FinaleContourOptions {
  /** Только что написанная глава. */
  chapterNumber: number;
  /** Сколько глав прогон уже обработал (1-based). */
  chaptersDone: number;
  /** Фазы, уже сработавшие в этом прогоне: каждая — не более одного раза. */
  fired: Set<string>;
  setPendingFinale: (info: PendingFinale | null) => void;
  setStatus: (message: string | null) => void;
  waitForFinale: () => Promise<FinaleContinueChoice | null>;
  stopped: () => boolean;
}

/** Итог контура: остановиться или дописать добавленные планом главы. */
interface FinaleContourResult {
  stopped: boolean;
  /** Сколько глав план добавил и автор решил дописать (0 — не идём дальше). */
  continueChapters: number;
}

/**
 * Ранняя фаза (~70%) — мягкий сигнал: прогон продолжается, иначе работа встала бы
 * на середине книги. Пред-финальная — жёсткая пауза: без плана завершения
 * финальная глава закрыла бы линии наугад.
 */
export async function runFinaleContour(
  options: FinaleContourOptions
): Promise<FinaleContourResult> {
  const book = useBookStore.getState().currentBook;
  // У сборника книжного финала нет: контур ему не нужен.
  if (!book || !hasBookFinale(book) || book.finaleConfig?.autoFinalize === false) {
    return { stopped: false, continueChapters: 0 };
  }

  const approach = assessFinaleApproach(book, options.chapterNumber);

  if (approach.phase === 'early' && !options.fired.has('early')) {
    options.fired.add('early');
    showActionToast('Пора вшить закрытия', {
      actionLabel: 'Открыть финал',
      description: `Открытых основных линий: ${approach.openMainThreads}. План завершения назначит, какая глава закроет какую линию.`,
      onAction: () => emitAppCommand({ type: 'open-finale', step: 'mode' }),
    });
  }

  if (!approach.shouldFinalize || options.fired.has('finale')) {
    return { stopped: false, continueChapters: 0 };
  }

  options.fired.add('finale');
  // Сколько глав было до плана: по этому числу считаются добавленные.
  const chaptersBefore = book.chapters.length;
  options.setPendingFinale({
    chapterNumber: options.chapterNumber,
    reason: approach.reason,
  });
  options.setStatus(finaleStageMessage(options.chapterNumber));
  const choice = await options.waitForFinale();
  options.setPendingFinale(null);
  if (options.stopped() || !choice) return { stopped: true, continueChapters: 0 };
  options.setStatus(null);

  if (!choice.continueRun) return { stopped: false, continueChapters: 0 };

  const fresh = useBookStore.getState().currentBook;
  const added = fresh ? planAddedChapters(fresh, chaptersBefore) : 0;
  const continueChapters = capContinueChapters(added, options.chaptersDone);

  pushRunEvent({
    kind: continueChapters > 0 ? 'resume' : 'warning',
    text:
      continueChapters > 0
        ? `План добавил ${added} глав — прогон продолжит`
        : added > 0
          ? `Прогон остановлен: добавлено сверх лимита (${MAX_RUN_CHAPTERS} глав на прогон)`
          : 'Прогон остановлен: план не добавил глав',
    chapterNumber: options.chapterNumber,
  });

  return { stopped: false, continueChapters };
}
