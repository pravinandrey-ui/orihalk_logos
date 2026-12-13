import { MutableRefObject } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Book, Chapter } from '../../types/book';
import { ProseGenerationResult } from '../../utils/proseCleaner';
import { resolveRunStages, stageMode } from '../../utils/pipelineResolve';
import { getSessionChannel, launchStageChannel } from '../../utils/launchChannel';
import { getStageChannelChoice } from '../../utils/uiPrefs';
import { runWriter } from '../../agents/runner';
import { recordAgentRun } from '../../utils/runTelemetry';
import { showError, showSuccess } from '../../utils/toast';
import { toast } from 'sonner';
import { ProposalsApi } from './useProposals';
import { RunContext } from './useRunContext';
import { WriterChannelBridge } from './workspaceTypes';
import { collectChapterMeta } from './chapterMetaRun';
import { targetChapterMissingMessage } from '../../data/errorMessages';
import { resolveApplyChapter } from '../../utils/applyTarget';

/** Глава, для которой запущен Writer. Фиксируется до первого `await`. */
interface WriterTarget {
  chapterId: string;
  /**
   * Версия текста на старте. Едет в предложение и оттуда в телеметрию: прогон,
   * стартовавший до ручной правки, не должен выглядеть прогоном по новому тексту.
   */
  textUpdatedAt?: number;
}

/** Проза: запись текста в главу и маршрутизация «API ↔ внешний чат» главного CTA. */
export function useWriterRun(args: {
  ctx: RunContext;
  proposals: ProposalsApi;
  book: { currentBook: Book | null; activeChapter: Chapter | undefined };
  bridge: MutableRefObject<WriterChannelBridge | null>;
}) {
  const { ctx, proposals, book } = args;
  const { currentBook, activeChapter } = book;

  /**
   * Доставка текста Writer. Пустая глава получает текст сразу в редактор — без
   * лишнего клика; непустую не перезаписываем молча, а отдаём в диалог
   * предложения (принять / заменить / дописать).
   *
   * Цель — `target.chapterId`, то есть глава, зафиксированная на старте запуска,
   * а не открытая сейчас: пока шёл стрим, автор мог переключить главу в дереве.
   */
  const applyWriterText = (genResult: ProseGenerationResult, target: WriterTarget) => {
    const store = useBookStore.getState();
    const chapter = resolveApplyChapter(store.currentBook, target.chapterId);
    if (!chapter) {
      showError(targetChapterMissingMessage('Мастер прозы'));
      return;
    }

    const hadContent = Boolean(chapter.content?.trim());
    if (import.meta.env.DEV) {
      console.debug('[WritingWorkspace] Writer завершил главу', {
        chapter: chapter.number,
        hadContent,
      });
    }

    if (!hadContent) {
      // Провенанс — до записи текста: `updateChapterContent` промоутит
      // `pendingRun` в `run` только по совпадению версии текста.
      recordAgentRun(chapter.id, 'writer', 'prose', {
        truncationSuspected: genResult.truncationSuspected,
        textUpdatedAt: target.textUpdatedAt,
      });
      store.updateChapterContent(
        chapter.id,
        genResult.prose,
        false,
        undefined,
        genResult.summary,
        genResult.continuationSuggestions,
        genResult.title
      );
      showSuccess('Текст главы записан в редактор');
      ctx.triggerBibleFreshnessAfterWrite();
      // Паспорт главы (название, итог, идеи) — отдельным запросом после текста:
      // прозе больше не нужно писать служебный блок после последней точки.
      void collectChapterMeta(chapter.id);
      return;
    }

    proposals.openTextProposal({
      agentId: 'writer',
      agentName: 'Мастер прозы',
      proposedText: genResult.prose,
      chapterId: chapter.id,
      suggestedTitle: genResult.title,
      summary: genResult.summary,
      continuationSuggestions: genResult.continuationSuggestions,
      // Телеметрия уезжает в предложение: автор скажет «Принять» — только тогда
      // прогон считается записанным (и только по версии со старта).
      run: {
        agentId: 'writer',
        kind: 'prose',
        textUpdatedAt: target.textUpdatedAt,
        truncationSuspected: genResult.truncationSuspected,
      },
    });
    showSuccess('Текст главы готов — проверьте предложение');
  };

  /**
   * API-ветка Мастера прозы — вынесена отдельно, чтобы маршрутизация по каналу
   * не зацикливалась: `runApiStage` и хоткей зовут её напрямую, минуя выбор канала.
   */
  const runWriterViaApi = async () => {
    // Занятость проверяется **до** любой работы: раньше «занято» ставилось уже
    // после проверки ключа и ожидания свежести Библии, и второй клик в этом
    // окне запускал второй прогон — то есть второй расход токенов.
    if (ctx.isBusy) return;
    const writerStage = currentBook
      ? resolveRunStages(currentBook).find(stage => stage.kind === 'prose')
      : undefined;
    if (!ctx.checkKeyBeforeRun(writerStage) || !currentBook || !activeChapter) return;
    // Глава и версия её текста фиксируются **до** `await`: за время проверки
    // свежести Библии и стрима автор мог переключить главу или поправить текст.
    const target: WriterTarget = {
      chapterId: activeChapter.id,
      textUpdatedAt: activeChapter.contentUpdatedAt,
    };
    const chapterNumber = activeChapter.number;
    const chapterPlan = activeChapter.plan;
    // Кнопка гаснет на всё время проверки: пока ждём решения по свежести Библии,
    // прогон уже начат.
    ctx.setIsBusy(true);
    ctx.setBusyAgentName('Мастер прозы…');
    try {
      const fresh = await ctx.ensureBibleFresh();
      if (!fresh) return;
      const genResult = await runWriter(currentBook, chapterNumber, chapterPlan, ctx.streamHandler);
      if (genResult && genResult.prose && genResult.prose.trim()) {
        applyWriterText(genResult, target);
        if (genResult.truncationSuspected) {
          toast.warning('Возможен обрыв главы', {
            description:
              'Мета-блок не найден — вероятно, ответ упёрся в лимит токенов агента. Увеличьте «Макс. токенов» у Мастера прозы в «Детали → Агенты» или разбейте главу на части.',
            duration: 9000,
          });
        }
      } else {
        showError(ctx.emptyOutputMessage('Мастер прозы'));
      }
    } catch (e) {
      ctx.reportAgentError(e, 'Ошибка написания текста главы');
    } finally {
      ctx.setIsBusy(false);
      ctx.setBusyAgentName(null);
    }
  };

  /**
   * Главный CTA «Написать текст»: канал берётся из этапа «проза», а не из пресета
   * кнопки. Раньше кнопка шла мимо пайплайна и всегда тратила API, даже если
   * этап настроен на внешний чат.
   */
  const handleRunWriter = () => {
    // Тот же гейт, что у API-ветки: пока идёт прогон, главный CTA не открывает
    // ни второй вызов, ни диалог канала.
    if (ctx.isBusy) return;
    // Явный выбор сессии (`API`/`Чат`) сильнее памяти пары «книга + этап»:
    // иначе переключатель обещал бы чат, а память молча уводила в API.
    const manual = getSessionChannel();
    if (manual === 'api') {
      void runWriterViaApi();
      return;
    }
    if (manual === 'external') {
      const freshBook = useBookStore.getState().currentBook;
      const stages = resolveRunStages(freshBook);
      const proseIndex = stages.findIndex(stage => stage.kind === 'prose');
      const proseStage = proseIndex >= 0 ? stages[proseIndex] : undefined;
      if (proseStage) {
        args.bridge.current?.openExternalStage(proseStage, proseIndex);
        return;
      }
    }

    const freshBook = useBookStore.getState().currentBook;
    // Свежий список этапов, а не замыкание рендера: обработчик может сработать
    // после смены книги или пресета пайплайна.
    const stages = resolveRunStages(freshBook);
    const proseIndex = stages.findIndex(stage => stage.kind === 'prose');
    const proseStage = proseIndex >= 0 ? stages[proseIndex] : undefined;

    if (
      !freshBook ||
      !proseStage ||
      launchStageChannel(proseStage, freshBook) === 'api'
    ) {
      void runWriterViaApi();
      return;
    }

    const proseMode = stageMode(proseStage);

    // Память на пару «книга + этап»: второй раз не спрашиваем. Память действует,
    // только пока режим этапа тот же, при котором её поставили: сменили режим —
    // спрашиваем заново, иначе «в API» молча перебивал бы «Внешний чат».
    //
    // Легаси-запись без `mode` (строка `'api'`/`'external'`) сюда не подходит:
    // неизвестно, при каком режиме её поставили, — это и был молчаливый уход в
    // API после смены режима на «Внешний чат». Цена — один лишний вопрос.
    const remembered = getStageChannelChoice(freshBook.id, proseStage.id);
    const sameMode = !!remembered && remembered.mode === proseMode;
    if (sameMode && remembered.choice === 'api') {
      void runWriterViaApi();
      return;
    }
    if (sameMode && remembered.choice === 'external') {
      args.bridge.current?.openExternalStage(proseStage, proseIndex);
      return;
    }
    args.bridge.current?.setChannelPrompt({ stage: proseStage, index: proseIndex, dontAsk: false });
  };

  return { applyWriterText, runWriterViaApi, handleRunWriter };
}

export type WriterRunApi = ReturnType<typeof useWriterRun>;
