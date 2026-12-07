import { useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { agentCallRoute } from '../../utils/stageModelRouting';
import { resolveTokenSaving } from '../../utils/tokenSaving';
import { Book, Chapter } from '../../types/book';
import { CritiqueResult } from '../../types/agent';
import { runCritic, runReviser } from '../../agents/runner';
import { chapterAnalysisFromCritique, qualityDelta } from '../../utils/quality';
import { launchAgentChannel } from '../../utils/launchChannel';
import { recordAgentRun } from '../../utils/runTelemetry';
import { showError, showInfo, showSuccess } from '../../utils/toast';
import { getGateConsent, resolveGateConsent } from '../../utils/gateConsent';
import { resolveApplyChapter } from '../../utils/applyTarget';
import { targetChapterMissingMessage } from '../../data/errorMessages';
import { reportError } from '../../utils/errorReporter';
import { guardChapterMarkup } from '../../utils/imageMarkerGuard';
import { acceptRevision } from '../../utils/revisionAccept';
import { RunContext } from './useRunContext';
import { RevisionReviewState, TextProposalState } from './workspaceTypes';

/**
 * Ревизия «до/после»: прогон Мастера ревизии, сравнение оценок Критика и
 * применение исправленного текста.
 *
 * Вынесено из `useAgentRuns`, чтобы файл не рос: здесь живёт только воронка
 * «ревизия → гейт качества → применение», а сборка «паспорта правок» остаётся
 * у вызывающего кода.
 */
export function useRevisionRun(args: {
  ctx: RunContext;
  book: { currentBook: Book | null; activeChapter: Chapter | undefined };
  critiqueResult: CritiqueResult | null;
  /** Глава, по которой уже есть свежая критика (для гейта «до»). */
  critiqueChapterId: string | null;
  /**
   * Открыть этап ревизии во внешнем чате. Возвращает `false`, если этапа в
   * пайплайне нет — тогда работает прежняя API-воронка.
   */
  openRevisionInChat: () => boolean;
  /** Оценка при внешнем Критике: вызов API запрещён — предлагаем чат. */
  openCriticInChat: () => void;
  onCloseCritic: () => void;
  onCloseContinuity: () => void;
  onRevisionApplied: (chapterId: string) => void;
  /**
   * «Сырой» ответ ревизии (полный текст вместо патчей) и слишком сильное ужатие
   * главы не пишутся молча — они становятся предложением текста.
   */
  openTextProposal: (proposal: TextProposalState) => void;
}) {
  const {
    ctx,
    book,
    critiqueResult,
    critiqueChapterId,
    openRevisionInChat,
    openCriticInChat,
    onCloseCritic,
    onCloseContinuity,
    onRevisionApplied,
    openTextProposal,
  } = args;
  const { currentBook, activeChapter } = book;

  const updateChapterContent = useBookStore(state => state.updateChapterContent);

  const [revisionReview, setRevisionReview] = useState<RevisionReviewState | null>(null);
  /**
   * Паспорт правок последнего запуска: кнопка «Переписать целиком» в диалоге
   * должна править по тем же замечаниям, а не по пустой строке.
   */
  const lastSummaryRef = useRef('');
  /**
   * Вопрос «оценивать ли ревизию»: «до/после» — вызовы Критика, поэтому без
   * согласия автора они не делаются. Вопрос показывается диалогом, ответ копит
   * resolver — состояние диалога живёт здесь, рендер — в `WorkspaceDialogs`.
   */
  const [qualityGateAsk, setQualityGateAsk] = useState<{
    chapterNumber: number;
    calls: number;
  } | null>(null);
  const qualityGateResolver = useRef<((assess: boolean) => void) | null>(null);

  const askQualityGate = (calls: number, chapterNumber: number): Promise<boolean> => {
    const consent = getGateConsent();
    if (consent === 'never') return Promise.resolve(false);
    if (consent === 'always') return Promise.resolve(true);
    return new Promise<boolean>(resolve => {
      qualityGateResolver.current = resolve;
      setQualityGateAsk({ chapterNumber, calls });
    });
  };

  /** Ответ на вопрос: `remember` — «больше не спрашивать в этой сессии». */
  const resolveQualityGate = (assess: boolean, remember = false) => {
    resolveGateConsent(assess ? 'assess' : 'skip', remember);
    setQualityGateAsk(null);
    const resolve = qualityGateResolver.current;
    qualityGateResolver.current = null;
    resolve?.(assess);
  };

  /**
   * Ревизия по сводке замечаний + гейт качества.
   *
   * `targetChapterId` — глава, по которой получены замечания (диалог критики или
   * непрерывности). Без неё работает прежний путь ручного запуска: активная
   * глава. Подстановки «активная вместо исчезнувшей» нет: ревизия чужого текста —
   * это тихая потеря правки.
   */
  const handleRunReviser = async (critiqueSummary: string, targetChapterId?: string | null) => {
    if (!currentBook) return;
    const target = targetChapterId
      ? resolveApplyChapter(currentBook, targetChapterId)
      : activeChapter;
    if (!target || !target.content) {
      if (targetChapterId) {
        reportError(
          new Error(`Глава ${targetChapterId} для ревизии не найдена`),
          'revision:target'
        );
        showError(targetChapterMissingMessage('Мастер ревизии'));
      }
      return;
    }
    // Канал ревизии решает этап книги: при «Внешнем чате» открываем диалог с уже
    // собранным промптом (паспорт правок + блок замечаний автора, который
    // собирает сборщик этапа), а API не трогаем. Раньше «Переписать по
    // замечаниям» молча уходило в API.
    if (launchAgentChannel(currentBook, 'reviser') === 'external' && openRevisionInChat()) {
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
    // Гейт качества — по провайдеру **ревизора**, а не глобально: у локального
    // сервера оценка «до/после» может быть слишком дорогой, а у облачного — нет.
    const qualityGate = resolveTokenSaving(
      agentCallRoute('reviser', currentBook).primary.provider
    ).qualityGate;
    const chapterId = target.id;
    const chapterNumber = target.number;
    const chapterTitle = target.title || `Глава ${chapterNumber}`;
    const original = target.content;
    ctx.setIsBusy(true);
    ctx.setBusyAgentName('Мастер ревизии…');
    try {
      // Номер главы обязателен: без него ревизор не видел ни меток автора, ни
      // фокала, ни ветки этой главы — во внешнем чате видел, в API нет.
      lastSummaryRef.current = critiqueSummary;
      const outcome = await runReviser(
        currentBook,
        chapterNumber,
        original,
        critiqueSummary,
        ctx.streamHandler
      );
      onCloseCritic();
      onCloseContinuity();

      // Одно правило «писать ли» на все входы: промах якорей не превращается в
      // переписанную главу, а сырой ответ — в текст без ведома автора.
      const verdict = acceptRevision({
        original,
        revised: outcome.text,
        aborted: outcome.aborted,
        parsedAsPatches: !outcome.rawText,
        failed: outcome.failed,
      });
      if (verdict.decision === 'reject') {
        showInfo(verdict.message);
        return;
      }
      if (verdict.decision === 'propose') {
        openTextProposal({
          agentName: 'Мастер ревизии',
          proposedText: outcome.text,
          chapterId,
          agentId: 'reviser',
          // Версия текста на старте: применение промоутит прогон только к тому
          // тексту, который модель читала.
          run: { agentId: 'reviser', kind: 'revision', textUpdatedAt: target.contentUpdatedAt },
        });
        showInfo(verdict.message);
        return;
      }

      const revised = outcome.text;
      if (!revised.trim()) {
        showError(ctx.emptyOutputMessage('Мастер ревизии'));
        return;
      }
      // Провенанс ставится на прогон, а не на применение: если текст примут,
      // `updateChapterContent` промоутит `pendingRun` в `run` по версии текста.
      recordAgentRun(chapterId, 'reviser', 'revision');

      const stats = {
        patches: outcome.applied.length + outcome.failed.length,
        applied: outcome.applied.length,
        failed: outcome.failed.length,
        truncated: outcome.truncated,
        fullRewrite: false,
      };

      // Сравнение текста без оценок: ревизия — главное, оценка — надстройка.
      const showPlainReview = () => {
        window.setTimeout(() => {
          setRevisionReview({
            chapterId,
            chapterTitle,
            originalText: original,
            revisedText: revised,
            stats,
          });
        }, 60);
      };

      // Гейт выключен: не тратим вызовы критика, показываем только сравнение текста.
      if (!qualityGate) {
        showPlainReview();
        return;
      }

      // Внешний Критик: API не трогаем вообще. Оценка возможна только в чате —
      // открываем его промпт, а сравнение текста показываем сразу.
      if (launchAgentChannel(currentBook, 'critic') === 'external') {
        showPlainReview();
        showInfo(
          'Оценка ревизии: Критик работает во внешнем чате — сравнение покажем без дельты, а оценку можно получить в его диалоге.'
        );
        openCriticInChat();
        return;
      }

      let before = critiqueChapterId === chapterId ? critiqueResult : null;
      // Согласие автора: «до/после» — вызовы Критика, а не бесплатная метрика.
      if (!(await askQualityGate(before ? 1 : 2, chapterNumber))) {
        showPlainReview();
        return;
      }
      if (!before) {
        ctx.setBusyAgentName('Литературный критик…');
        before = await runCritic(currentBook, original, chapterNumber);
      }

      ctx.setBusyAgentName('Оценка ревизии…');
      const after = await runCritic(currentBook, revised, chapterNumber);

      if (before && after) {
        window.setTimeout(() => {
          setRevisionReview({
            chapterId,
            chapterTitle,
            originalText: original,
            revisedText: revised,
            before,
            after,
            stats,
          });
        }, 60);
      } else {
        showError('Не удалось оценить качество ревизии. Попробуйте ещё раз.');
      }
    } catch (e) {
      ctx.reportAgentError(e, 'Ошибка ревизии текста');
    } finally {
      ctx.setIsBusy(false);
      ctx.setBusyAgentName(null);
    }
  };

  /** Принять ревизию: заменяем текст, оригинал уходит в архив версий. */
  const handleAcceptRevision = () => {
    const review = revisionReview;
    if (!review) return;
    updateChapterContent(
      review.chapterId,
      review.revisedText,
      true,
      `Ревизия по замечаниям (${new Date().toLocaleTimeString()})`
    );
    // Оригинал уходит в историю версий — оттуда иллюстрации и вернутся, если
    // ревизия их потеряла.
    guardChapterMarkup(review.originalText, review.revisedText, 'Мастер ревизии');
    // «До/после» и вердикт гейта — в провенанс прогона: раздел читает их оттуда,
    // а не пересчитывает оценки задним числом.
    if (review.before && review.after) {
      const delta = qualityDelta(review.before, review.after);
      const store = useBookStore.getState();
      store.setChapterAnalysis(review.chapterId, chapterAnalysisFromCritique(review.after));
      store.setRevisionOutcome(review.chapterId, {
        before: delta.before,
        after: delta.after,
        verdict: delta.verdict,
        at: Date.now(),
      });
    }
    onRevisionApplied(review.chapterId);
    setRevisionReview(null);
    showSuccess('Ревизия применена — оригинал сохранён в истории версий');
  };

  const handleKeepRevision = () => {
    setRevisionReview(null);
    showSuccess('Оставлен исходный текст главы');
  };

  /**
   * «Переписать целиком» — явный вход в полную регенерацию.
   *
   * Появился здесь потому, что автопереписывание при промахе якорей убрано:
   * раньше это был скрытый второй вызов, теперь — действие автора в диалоге
   * сравнения, с теми же замечаниями (`lastSummaryRef`).
   */
  const handleFullRewrite = async () => {
    const review = revisionReview;
    if (!review || !currentBook) return;
    const chapter = resolveApplyChapter(currentBook, review.chapterId);
    if (!chapter?.content) {
      showError(targetChapterMissingMessage('Мастер ревизии'));
      return;
    }
    if (!ctx.checkKeyBeforeRun()) return;
    ctx.setIsBusy(true);
    ctx.setBusyAgentName('Мастер ревизии…');
    try {
      const outcome = await runReviser(
        currentBook,
        chapter.number,
        chapter.content,
        lastSummaryRef.current,
        ctx.streamHandler,
        undefined,
        { mode: 'full' }
      );
      if (!outcome.text.trim()) {
        showError(ctx.emptyOutputMessage('Мастер ревизии'));
        return;
      }
      setRevisionReview({
        chapterId: review.chapterId,
        chapterTitle: review.chapterTitle,
        originalText: chapter.content,
        revisedText: outcome.text,
        stats: { patches: 0, applied: 0, failed: 0, truncated: false, fullRewrite: true },
      });
    } catch (e) {
      ctx.reportAgentError(e, 'Ошибка ревизии текста');
    } finally {
      ctx.setIsBusy(false);
      ctx.setBusyAgentName(null);
    }
  };

  return {
    revisionReview,
    setRevisionReview,
    qualityGateAsk,
    resolveQualityGate,
    handleRunReviser,
    handleAcceptRevision,
    handleKeepRevision,
    handleFullRewrite,
  };
}
