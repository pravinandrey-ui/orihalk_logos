import { useEffect, useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Chapter } from '../../types/book';
import { showError, showSuccess } from '../../utils/toast';
import { reportError } from '../../utils/errorReporter';
import { guardChapterMarkup } from '../../utils/imageMarkerGuard';
import { TextProposalState } from './workspaceTypes';
import { RunContext } from './useRunContext';
import { collectChapterMeta } from './chapterMetaRun';
import { targetChapterMissingMessage } from '../../data/errorMessages';
import { resolveApplyChapter } from '../../utils/applyTarget';
import { markStageCompleted, recordAgentRun } from '../../utils/runTelemetry';

/**
 * Предложения текста: диалог «принять / заменить / дописать», идеи Writer для
 * следующей главы и добавление идей в план текущей.
 *
 * Две вещи держат этот хук честным:
 *  - цель записи — `proposal.chapterId`, а не активная глава: модель работала на
 *    главе, зафиксированной на старте, а автор мог переключить открытую;
 *  - провенанс и отметка шага ставятся **по факту применения**, а не в момент
 *    ответа модели: «Отклонить» не должно закрывать шаг «Редактура».
 *
 * Обработчики намеренно не мемоизируются: они должны видеть актуальное
 * состояние стора (как и раньше, когда жили прямо в компоненте).
 */
export function useProposals(ctx: RunContext) {
  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  const [textProposal, setTextProposal] = useState<TextProposalState | null>(null);
  // Один диалог — один слот. Второй ответ ревизии не должен молча затирать
  // первый: он ждёт в очереди и открывается после закрытия текущего.
  const [proposalQueue, setProposalQueue] = useState<TextProposalState[]>([]);
  const textProposalRef = useRef<TextProposalState | null>(null);
  textProposalRef.current = textProposal;

  const openTextProposal = (proposal: TextProposalState) => {
    window.setTimeout(() => {
      if (textProposalRef.current) {
        setProposalQueue(queue => [...queue, proposal]);
        return;
      }
      textProposalRef.current = proposal;
      setTextProposal(proposal);
    }, 60);
  };

  // Закрыли текущее — показываем следующее из очереди, а не теряем его.
  useEffect(() => {
    if (textProposal || proposalQueue.length === 0) return;
    const [next, ...rest] = proposalQueue;
    textProposalRef.current = next;
    setTextProposal(next);
    setProposalQueue(rest);
  }, [textProposal, proposalQueue]);

  /**
   * Один шов применения предложения: резолв цели → провенанс → запись текста →
   * отметка шага. Порядок смысловой: `updateChapterContent` промоутит `pendingRun`
   * в `run` только если прогон стартовал из заменяемой версии текста.
   *
   * Пропавшая глава — тост и **открытый** диалог: текст предложения не теряется,
   * автор копирует его вручную или закрывает сам.
   */
  const applyProposal = (proposal: TextProposalState, write: (chapter: Chapter) => void) => {
    const chapter = resolveApplyChapter(useBookStore.getState().currentBook, proposal.chapterId);
    if (!chapter) {
      showError(targetChapterMissingMessage(proposal.agentName));
      return;
    }

    const run = proposal.run;
    if (run) {
      recordAgentRun(chapter.id, run.agentId, run.kind, {
        truncationSuspected: run.truncationSuspected,
        textUpdatedAt: run.textUpdatedAt,
      });
    }

    // Провенанс обязан идти **до** записи: `updateChapterContent` промоутит
    // `pendingRun` в `run` только при совпадении версии текста. Поэтому сбой
    // записи ловим здесь, а не меняем порядок: диалог остаётся открытым (текст
    // предложения у автора), а сбой уходит в журнал, а не теряется.
    try {
      write(chapter);
    } catch (error) {
      reportError(error, 'proposal:apply');
      return;
    }

    if (proposal.markStage) {
      markStageCompleted(chapter.id, proposal.markStage.kind, proposal.markStage.agentId);
    }

    setTextProposal(null);
    // Любой применённый текст делает Библию потенциально устаревшей — не только Writer.
    ctx.triggerBibleFreshnessAfterWrite();
    // Паспорт собирается по уже записанному тексту, а не по предложению:
    // отклонённое предложение не должно оставлять чужой итог. Если писатель уже
    // принёс итог и идеи, повторный запрос — лишний оплаченный вызов.
    const writerPassportReady =
      !!proposal.summary?.trim() && (proposal.continuationSuggestions?.length ?? 0) > 0;
    if (!writerPassportReady) void collectChapterMeta(chapter.id);
  };

  const acceptProposal = () => {
    if (!textProposal) return;
    applyProposal(textProposal, chapter => {
      updateChapterContent(
        chapter.id,
        textProposal.proposedText,
        false,
        undefined,
        textProposal.summary,
        textProposal.continuationSuggestions,
        textProposal.suggestedTitle
      );
      guardChapterMarkup(chapter.content, textProposal.proposedText, textProposal.agentName);
    });
  };

  const replaceProposal = () => {
    if (!textProposal) return;
    applyProposal(textProposal, chapter => {
      updateChapterContent(
        chapter.id,
        textProposal.proposedText,
        true,
        `Замена текста после: ${textProposal.agentName}`,
        textProposal.summary,
        textProposal.continuationSuggestions,
        textProposal.suggestedTitle
      );
      guardChapterMarkup(chapter.content, textProposal.proposedText, textProposal.agentName);
    });
  };

  const appendProposal = () => {
    if (!textProposal) return;
    applyProposal(textProposal, chapter => {
      const current = chapter.content || '';
      const combined = current.trim()
        ? `${current.trim()}\n\n${textProposal.proposedText}`
        : textProposal.proposedText;

      updateChapterContent(
        chapter.id,
        combined,
        true,
        `Дописано в конец после: ${textProposal.agentName}`,
        textProposal.summary,
        textProposal.continuationSuggestions,
        textProposal.suggestedTitle
      );
    });
  };

  const useIdeaForNextChapter = (idea: string) => {
    const state = useBookStore.getState();
    const currentBook = state.currentBook;
    const active =
      currentBook?.chapters.find(ch => ch.id === state.activeChapterId) ?? currentBook?.chapters[0];
    if (!currentBook || !active) return;

    const idx = currentBook.chapters.findIndex(ch => ch.id === active.id);
    const next = idx >= 0 ? currentBook.chapters[idx + 1] : undefined;
    const block = `Ориентир из идей Writer:\n${idea}`;

    if (next) {
      state.appendChapterPlan(next.id, block);
      state.setActiveChapter(next.id);
      showSuccess(`Идея добавлена в план главы ${next.number}`);
    } else {
      const newCh = state.addChapter(`Глава ${active.number + 1}`);
      if (newCh) {
        useBookStore.getState().appendChapterPlan(newCh.id, block);
        // Глава с планом — то, что пользователь только что попросил: открываем её.
        useBookStore.getState().setActiveChapter(newCh.id);
      }
      showSuccess('Создана новая глава с выбранной идеей в плане');
    }
    setTextProposal(null);
  };

  const addIdeasToCurrentPlan = (ideas: string[]) => {
    if (ideas.length === 0) return;
    const state = useBookStore.getState();
    const currentBook = state.currentBook;
    const active =
      currentBook?.chapters.find(ch => ch.id === state.activeChapterId) ?? currentBook?.chapters[0];
    if (!active) return;
    const block = `Идеи развития (из предложений Writer):\n${ideas.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
    state.appendChapterPlan(active.id, block);
    showSuccess(`Добавлено идей в план: ${ideas.length}`);
  };

  return {
    textProposal,
    setTextProposal,
    openTextProposal,
    acceptProposal,
    replaceProposal,
    appendProposal,
    useIdeaForNextChapter,
    addIdeasToCurrentPlan,
  };
}

export type ProposalsApi = ReturnType<typeof useProposals>;
