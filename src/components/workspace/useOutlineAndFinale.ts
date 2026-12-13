import { useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Book, Chapter } from '../../types/book';
import { BookScenarioOptions } from './BookScenarioDialog';
import { FinaleStep } from './FinaleDialog';
import { useContinuousGeneration } from '../../hooks/useContinuousGeneration';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { launchStageChannel } from '../../utils/launchChannel';
import { runDependentOutline, runStaticOutline, OutlineChapter } from '../../agents/runner';
import { showActionToast, showSuccess } from '../../utils/toast';
import { resolveChapterToOpen } from '../../utils/chapterAdvance';
import { ExternalStageApi } from './useExternalStageFlow';
import { RunContext } from './useRunContext';

/** Непрерывный прогон: контракт берём из самого хука, чтобы не расходиться. */
type ContinuousApi = ReturnType<typeof useContinuousGeneration>;

/**
 * Сценарий книги и финализация: построение планов пачкой (статично/зависимо),
 * диалоги непрерывной генерации и финала. Прогон, остановившийся у финала,
 * снимается с паузы тем же обработчиком, что и ручной запуск.
 */
export function useOutlineAndFinale(args: {
  ctx: RunContext;
  external: ExternalStageApi;
  book: { currentBook: Book | null; activeChapter: Chapter | undefined };
  continuous: ContinuousApi;
}) {
  const { ctx, external, book, continuous } = args;
  const { currentBook, activeChapter } = book;

  // Сценарий книги (охват/режим).
  const [isScenarioOpen, setIsScenarioOpen] = useState(false);
  // Непрерывная генерация: диалог настроек и предвыбранный канал прогона.
  // Режим глав (статично / зависимая цепочка) больше не приходит снаружи: он
  // выбирается внутри диалога, как и записано в книге.
  const [isGenConfigOpen, setIsGenConfigOpen] = useState(false);
  const [genDefaultChannel, setGenDefaultChannel] = useState<'api' | 'external' | undefined>(
    undefined
  );
  // Финализация книги (тип финала → план завершения → аудит).
  const [isFinaleOpen, setIsFinaleOpen] = useState(false);
  const [finaleStep, setFinaleStep] = useState<FinaleStep>('mode');
  const [finaleFromContinuous, setFinaleFromContinuous] = useState(false);

  /** Записывает планы в книгу и возвращает номера глав, которым план достался. */
  const applyOutlinePlans = (outline: OutlineChapter[]): number[] => {
    const plannedNumbers: number[] = [];
    for (const item of outline) {
      const store = useBookStore.getState();
      let chapter: Chapter | null | undefined = store.currentBook?.chapters.find(
        ch => ch.number === item.number
      );
      if (!chapter) {
        chapter = useBookStore.getState().addChapter(item.title || `Глава ${item.number}`);
      }
      if (!chapter) continue;
      useBookStore.getState().updateChapterPlan(chapter.id, item.plan);
      // Планировщик возвращает короткое название вместе с планом — показываем его в дереве.
      if (item.title) {
        useBookStore.getState().updateChapterTitle(chapter.id, item.title, { source: 'ai' });
      }
      plannedNumbers.push(item.number);
    }
    return plannedNumbers;
  };

  /**
   * Переход на спланированную главу: открываем первую главу впереди текущей,
   * в которой ещё нет текста. Тост даёт откат — план мог строиться пачкой на
   * 2–5 глав, и возврат к законченной главе должен стоить одного клика.
   * Во время прогона не переключаем: у него свой указатель главы.
   *
   * `previousId` — глава, в которой пользователь был ДО записи плана:
   * `addChapter` уводит активную главу на созданную, поэтому точку возврата
   * нужно снимать заранее.
   */
  const openPlannedChapter = (plannedNumbers: number[], previousId: string | null) => {
    const store = useBookStore.getState();
    const previous = store.currentBook?.chapters.find(ch => ch.id === previousId);
    // Возвращаться некуда: активной главы до записи плана не было (пустая книга,
    // главы создал сам план) — остаётся созданная главой. Это не отказ, а норма.
    if (!previous) return;
    // Во время прогона главу не переключаем — у него свой указатель, — но и
    // подменённую `addChapter` активную главу не оставляем: точка возврата
    // снимается до записи плана, значит восстановить её нужно в каждой ветке отказа.
    if (continuous.isRunning) {
      store.setActiveChapter(previous.id);
      return;
    }
    const target = resolveChapterToOpen(store.currentBook, plannedNumbers, previous.number);
    if (!target) {
      store.setActiveChapter(previous.id);
      return;
    }
    store.setActiveChapter(target.id);
    showActionToast(`Открыта глава ${target.number} — план готов`, {
      actionLabel: `Вернуться в главу ${previous.number}`,
      onAction: () => useBookStore.getState().setActiveChapter(previous.id),
    });
  };

  const handleRunBookScenario = async (options: BookScenarioOptions) => {
    const writerStage = currentBook
      ? resolveRunStages(currentBook).find(stage => stage.kind === 'prose')
      : undefined;
    if (options.writeText && !ctx.checkKeyBeforeRun(writerStage)) return;
    if (options.writeText) {
      const fresh = await ctx.ensureBibleFresh();
      if (!fresh) return;
    }

    ctx.setBusyAgentName('Сценарий книги…');

    if (options.writeText) {
      // Сразу писать текст: непрерывная генерация в выбранном режиме. Внешние
      // этапы она не трогает — остановится и откроет диалог внешнего чата.
      continuous.start({
        chaptersToGenerate: options.count,
        startNumber: options.startNumber,
        mode: options.mode,
        pauseBetweenChapters: false,
      });
      ctx.setBusyAgentName(null);
      showSuccess('Сценарий книги запущен');
      return;
    }

    // Только контур, но этап «План» книги может быть настроен на внешний чат:
    // тогда API не трогаем, а открываем диалог ручного выполнения.
    const scenarioBook = useBookStore.getState().currentBook;
    const stageList = resolveRunStages(scenarioBook);
    const planStage = stageList.find(s => s.kind === 'plan');
    if (planStage && launchStageChannel(planStage, scenarioBook) === 'external') {
      const planIndex = stageList.indexOf(planStage);
      // Диалог и есть ответ на клик: второй тост «Открыть» приглашал бы к тому же
      // действию повторно.
      external.openExternalStage(planStage, planIndex);
      ctx.setBusyAgentName(null);
      return;
    }

    ctx.setIsBusy(true);
    try {
      const activeBook = useBookStore.getState().currentBook;
      if (!activeBook) return;
      const outline =
        options.mode === 'dependent'
          ? await runDependentOutline(
              activeBook,
              options.startNumber,
              options.count,
              ctx.streamHandler
            )
          : await runStaticOutline(
              activeBook,
              options.startNumber,
              options.count,
              ctx.streamHandler
            );
      const previousId = useBookStore.getState().activeChapterId;
      const plannedNumbers = applyOutlinePlans(outline);
      showSuccess(`План построен: ${outline.length} глав(ы)`);
      openPlannedChapter(plannedNumbers, previousId);
    } catch (e) {
      ctx.reportAgentError(e, 'Ошибка построения сценария книги');
    } finally {
      ctx.setIsBusy(false);
      ctx.setBusyAgentName(null);
    }
  };

  /**
   * Открыть диалог непрерывной генерации. Канал приходит из переключателя
   * строки действий: пользователь уже выбрал, как ему удобно, — диалог не
   * сбрасывает выбор на «Как настроено».
   */
  const openGenSettings = (channel?: 'api' | 'external') => {
    setGenDefaultChannel(channel);
    setIsGenConfigOpen(true);
  };

  /** Открывает диалог финализации. `fromContinuous` — прогон ждёт финализацию. */
  const openFinale = (step: FinaleStep, fromContinuous: boolean) => {
    setFinaleStep(step);
    setFinaleFromContinuous(fromContinuous);
    setIsFinaleOpen(true);
  };

  /**
   * Диалог финализации завершён: снимаем паузу прогона, если он её ждал.
   * `continueWith` — автор выбрал дописать главы, которые добавил план.
   */
  const handleFinaleFinished = (_applied: boolean, continueWith?: boolean) => {
    setIsFinaleOpen(false);
    if (finaleFromContinuous) {
      setFinaleFromContinuous(false);
      continuous.resumeAfterFinale({ continueRun: continueWith === true });
    }
  };

  return {
    isScenarioOpen,
    setIsScenarioOpen,
    isGenConfigOpen,
    setIsGenConfigOpen,
    genDefaultChannel,
    setGenDefaultChannel,
    openGenSettings,
    isFinaleOpen,
    setIsFinaleOpen,
    finaleStep,
    finaleFromContinuous,
    openFinale,
    handleFinaleFinished,
    handleRunBookScenario,
    applyOutlinePlans,
    // Данные для диалогов и прогона (свежие значения рендера).
    activeChapterNumber: activeChapter?.number ?? 1,
    book: currentBook,
  };
}

export type OutlineAndFinaleApi = ReturnType<typeof useOutlineAndFinale>;
