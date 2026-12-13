import { useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useRunStore, pushRunEvent } from '../../stores/useRunStore';
import { agentCallRoute } from '../../utils/stageModelRouting';
import { resolveTokenSaving } from '../../utils/tokenSaving';
import { Book, Chapter } from '../../types/book';
import { CritiqueResult } from '../../types/agent';
import { runCritic, runReviser } from '../../agents/runner';
import { chapterAnalysisFromCritique, qualityDelta } from '../../utils/quality';
import { launchAgentChannel } from '../../utils/launchChannel';
import { recordAgentRun } from '../../utils/runTelemetry';
import { showError, showInfo, showSuccess } from '../../utils/toast';
import { askConfirm } from '../../utils/confirmAction';
import { getGateConsent, resolveGateConsent } from '../../utils/gateConsent';
import { resolveApplyChapter } from '../../utils/applyTarget';
import { targetChapterMissingMessage } from '../../data/errorMessages';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { reportError } from '../../utils/errorReporter';
import { guardChapterMarkup } from '../../utils/imageMarkerGuard';
import { acceptRevision } from '../../utils/revisionAccept';
import type {
  RevisionRemarkBreakdown,
  RevisionReviewState,
} from '../../types/revision';
import { checkRevisionIntegrity } from '../../utils/revisionIntegrity';
import { checkRevisionBudget } from '../../utils/revisionBudget';
import { compareProseQuality, proseThresholdsForLevel } from '../../utils/proseQuality';
import { resolveHumanizationLevel } from '../../utils/humanizationLevel';
import { checkRevisionApplyTarget } from '../../utils/revisionApplyGuard';
import { isMarkupOnlyChange } from '../../utils/textVersion';
import { applyRevisionPatches } from '../../utils/patchApplier';
import { RunContext } from './useRunContext';
import { TextProposalState } from './workspaceTypes';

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
  /** Версия текста, по которой получена критика; `null` — версия неизвестна. */
  critiqueTextUpdatedAt: number | null;
  /**
   * Открыть этап ревизии во внешнем чате. Возвращает `false`, если этапа в
   * пайплайне нет — тогда работает прежняя API-воронка.
   */
  openRevisionInChat: (critiqueSummary: string, targetChapterId?: string | null) => boolean;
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
    critiqueTextUpdatedAt,
    openRevisionInChat,
    openCriticInChat,
    onCloseCritic,
    onCloseContinuity,
    onRevisionApplied,
    openTextProposal,
  } = args;
  const { currentBook, activeChapter } = book;

  const updateChapterContent = useBookStore(state => state.updateChapterContent);
  // Диалог сравнения — сессия прогона, а не локальный стейт: вариант C и триаж
  // патчей должны переживать перерисовку хука, а `beginRun` закрывает диалог
  // прошлого прогона одним сбросом.
  const revisionReview = useRunStore(state => state.revisionReview);
  const setRevisionReview = useRunStore(state => state.setRevisionReview);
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
   * Решение всё ещё относится к этой книге и (для записи) к тому же тексту.
   * «Оставить оригинал» и «Переписать целиком» текст не перезаписывают, поэтому
   * для них проверка текста не нужна.
   */
  const guardRevisionApply = (
    review: RevisionReviewState,
    options: { text: boolean }
  ): boolean => {
    const block = checkRevisionApplyTarget(review, useBookStore.getState().currentBook);
    if (block === 'book') {
      setRevisionReview(null);
      showInfo('Ревизия относится к другой книге — она закрыта.');
      return false;
    }
    if (block === 'chapter') {
      showError('Глава ревизии не найдена — текст не изменён.');
      setRevisionReview(null);
      return false;
    }
    if (options.text && block === 'text') {
      showInfo(
        'Текст главы изменился после ревизии — правка не применена. Запустите ревизию заново.'
      );
      return false;
    }
    return true;
  };

  /**
   * Ревизия по сводке замечаний + гейт качества.
   *
   * `targetChapterId` — глава, по которой получены замечания (диалог критики или
   * непрерывности). Без неё работает прежний путь ручного запуска: активная
   * глава. Подстановки «активная вместо исчезнувшей» нет: ревизия чужого текста —
   * это тихая потеря правки.
   */
  const handleRunReviser = async (
    critiqueSummary: string,
    targetChapterId?: string | null,
    remarks?: RevisionRemarkBreakdown
  ) => {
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
    if (
      launchAgentChannel(currentBook, 'reviser') === 'external' &&
      openRevisionInChat(critiqueSummary, targetChapterId ?? target.id)
    ) {
      return;
    }
    if (
      !ctx.checkKeyBeforeRun(
        currentBook ? resolveRunStages(currentBook).find(stage => stage.agentId === 'reviser') : undefined
      )
    )
      return;
    // Гейт качества — по провайдеру **ревизора**, а не глобально: у локального
    // сервера оценка «до/после» может быть слишком дорогой, а у облачного — нет.
    const qualityGate = resolveTokenSaving(
      agentCallRoute('reviser', currentBook).primary.provider
    ).qualityGate;
    const chapterId = target.id;
    const chapterNumber = target.number;
    const chapterTitle = target.title || `Глава ${chapterNumber}`;
    const original = target.content;
    // Тот же предохранитель, что у остальных ручных агентов: два запуска
    // ревизии подряд — двойной расход и две записи в одну главу.
    if (ctx.isBusy) {
      showInfo('Запуск уже идёт — дождитесь ответа.');
      return;
    }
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
      const integrity = checkRevisionIntegrity({
        original,
        revised: outcome.text,
        patches: outcome.applied,
      });
      const budget = checkRevisionBudget(original, outcome.text, outcome.applied);
      const verdict = acceptRevision({
        original,
        revised: outcome.text,
        aborted: outcome.aborted,
        parsedAsPatches: !outcome.rawText,
        failed: outcome.failed,
        integrity,
        budget,
      });
      const revised = outcome.text;
      if (!revised.trim()) {
        showError(ctx.emptyOutputMessage('Мастер ревизии'));
        return;
      }

      const stats = {
        patches: outcome.applied.length + outcome.failed.length,
        applied: outcome.applied.length,
        failed: outcome.failed.length,
        truncated: outcome.truncated,
        fullRewrite: false,
      };
      // Симптомы прозы — второй, детерминированный судья рядом с критиком.
      const prose = compareProseQuality(original, revised, {
        thresholds: proseThresholdsForLevel(resolveHumanizationLevel(currentBook)),
      });

      // Сравнение текста без оценок: ревизия — главное, оценка — надстройка.
      const showReview = (integrityBlocked = false) => {
        window.setTimeout(() => {
          setRevisionReview({
            bookId: currentBook.id,
            chapterId,
            chapterTitle,
            originalText: original,
            revisedText: revised,
            stats,
            patches: outcome.applied,
            integrity,
            budget,
            prose,
            passport: critiqueSummary,
            ...(remarks ? { remarks } : {}),
            ...(integrityBlocked ? { integrityBlocked: true } : {}),
          });
        }, 60);
      };
      const showPlainReview = () => showReview();

      if (verdict.decision === 'reject') {
        // P0-нарушение целостности — не повод молча выбросить оплаченный ответ:
        // ручной диалог показывает текст и спрашивает подтверждение. Headless-
        // прогон этот флаг не читает и по-прежнему ничего не пишет.
        if (verdict.integrityBlocked) {
          showReview(true);
          showInfo(
            'Ревизия меняет факт без зависимых упоминаний — сравните текст и подтвердите применение отдельно.'
          );
          return;
        }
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

      // Провенанс пишется только при применении: «оставить оригинал» не должно
      // оставлять `pendingRun` ревизора, который потом припишет ему чужой текст.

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

      // «До» годится, только если критика снята с этой же версии текста:
      // иначе дельта сравнивает старый текст с новым.
      const critiqueIsFresh =
        critiqueChapterId === chapterId &&
        critiqueTextUpdatedAt !== null &&
        critiqueTextUpdatedAt === target.contentUpdatedAt;
      let before = critiqueIsFresh ? critiqueResult : null;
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
            bookId: currentBook.id,
            chapterId,
            chapterTitle,
            originalText: original,
            revisedText: revised,
            before,
            after,
            stats,
            patches: outcome.applied,
            integrity,
            budget,
            prose,
            passport: critiqueSummary,
            ...(remarks ? { remarks } : {}),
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

  /** Принять ревизию целиком: заменяем текст, оригинал уходит в архив версий. */
  const handleAcceptRevision = async () => {
    const review = revisionReview;
    if (!review) return;
    if (!guardRevisionApply(review, { text: true })) return;
    if (review.integrityBlocked) {
      const reason =
        review.integrity?.issues.map(issue => issue.message).join('; ') ??
        'факт изменён без зависимых упоминаний';
      const confirmed = await askConfirm({
        title: 'Применить ревизию с нарушением целостности?',
        description: `${reason}. Оригинал останется в истории версий, решение попадёт в журнал прогона.`,
        confirmLabel: 'Применить всё равно',
        danger: true,
      });
      if (!confirmed) return;
      // Пока автор читал подтверждение, диалог могли закрыть или текст главы
      // могли изменить (например, непрерывный прогон). Проверяем ещё раз.
      if (useRunStore.getState().revisionReview !== review) return;
      if (!guardRevisionApply(review, { text: true })) return;
      pushRunEvent({
        kind: 'warning',
        text: `Ревизия применена вопреки целостности: ${reason} · глава ${review.chapterTitle}`,
      });
    }
    // Идентичный текст и правка только разметки не проходят ветку промоушена
    // `pendingRun` в `updateChapterContent`: если записать прогон, он останется
    // висеть и позже припишет ревизору чужой текст. Провенанс — только на
    // реальную правку прозы.
    const noProseChange =
      review.revisedText === review.originalText ||
      isMarkupOnlyChange(review.originalText, review.revisedText);
    if (noProseChange) {
      updateChapterContent(
        review.chapterId,
        review.revisedText,
        false,
        'Ревизия: без изменения прозы'
      );
      setRevisionReview(null);
      showInfo('Ревизия не изменила прозу — провенанс прогона не записан.');
      return;
    }
    // Провенанс — непосредственно перед записью: `updateChapterContent`
    // промоутит `pendingRun` в `run` по текущей версии текста.
    recordAgentRun(review.chapterId, 'reviser', 'revision');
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
    const delta =
      review.before && review.after ? qualityDelta(review.before, review.after) : null;
    const store = useBookStore.getState();
    if (review.before && review.after) {
      store.setChapterAnalysis(review.chapterId, chapterAnalysisFromCritique(review.after));
    }
    // Выбор «ревизия целиком» пишется всегда, даже без гейта качества: это
    // решение автора, и аналитика не должна считать его отсутствием решения.
    store.setRevisionOutcome(review.chapterId, {
      ...(delta ? { before: delta.before, after: delta.after, verdict: delta.verdict } : { verdict: 'parity' }),
      at: Date.now(),
      choice: 'revision',
      ...(review.patches ? { patches: { total: review.patches.length, applied: review.patches.length } } : {}),
      ...(review.remarks ? { remarks: review.remarks } : {}),
    });
    onRevisionApplied(review.chapterId);
    setRevisionReview(null);
    showSuccess('Ревизия применена — оригинал сохранён в истории версий');
  };

  /**
   * Вариант C: применить только выбранные патчи.
   *
   * Патчи уже прошли апплаер целиком, поэтому подмножество сходится по тем же
   * якорям. Оценку «после» здесь не пишем: она относится к полной ревизии, а не
   * к выбранному тексту — иначе аналитика получила бы чужой балл.
   */
  const handleApplySelectedPatches = async (indexes: number[]) => {
    const review = revisionReview;
    if (!review?.patches || review.patches.length === 0) return;
    if (!guardRevisionApply(review, { text: true })) return;
    const selectedSet = new Set(indexes);
    const selected = review.patches.filter((_, index) => selectedSet.has(index));
    if (selected.length === 0) {
      showInfo('Не выбрано ни одной правки — текст главы не изменён.');
      return;
    }
    const result = applyRevisionPatches(review.originalText, selected);
    if (result.aborted) {
      showError(
        `Выбранные правки не применились: ${result.failed[0]?.reason ?? 'якорь не найден'} — текст не изменён`
      );
      return;
    }
    if (result.text === review.originalText) {
      showInfo('Выбранные правки не изменили текст.');
      return;
    }
    if (isMarkupOnlyChange(review.originalText, result.text)) {
      updateChapterContent(
        review.chapterId,
        result.text,
        false,
        'Ревизия: только разметка'
      );
      setRevisionReview(null);
      showInfo('Выбранные правки изменили только разметку — провенанс не записан.');
      return;
    }
    // Подмножество патчей проверяется заново: если автор исключил «виновный»
    // патч, P0 исчезает и подтверждение не нужно.
    const subsetIntegrity = checkRevisionIntegrity({
      original: review.originalText,
      revised: result.text,
      patches: selected,
    });
    if (subsetIntegrity.requiresWholePass) {
      const reason = subsetIntegrity.issues.map(issue => issue.message).join('; ');
      const confirmed = await askConfirm({
        title: 'Применить выбранные правки с нарушением целостности?',
        description: `${reason}. Оригинал останется в истории версий, решение попадёт в журнал прогона.`,
        confirmLabel: 'Применить всё равно',
        danger: true,
      });
      if (!confirmed) return;
      if (useRunStore.getState().revisionReview !== review) return;
      if (!guardRevisionApply(review, { text: true })) return;
      pushRunEvent({
        kind: 'warning',
        text: `Выборочные правки применены вопреки целостности: ${reason} · глава ${review.chapterTitle}`,
      });
    }
    recordAgentRun(review.chapterId, 'reviser', 'revision');
    updateChapterContent(
      review.chapterId,
      result.text,
      true,
      `Ревизия: выборочные правки (${selected.length} из ${review.patches.length})`
    );
    guardChapterMarkup(review.originalText, result.text, 'Мастер ревизии');
    const delta =
      review.before && review.after ? qualityDelta(review.before, review.after) : null;
    useBookStore.getState().setRevisionOutcome(review.chapterId, {
      ...(delta ? { before: delta.before, verdict: delta.verdict } : { verdict: 'parity' }),
      at: Date.now(),
      choice: 'selected',
      patches: { total: review.patches.length, applied: selected.length },
      ...(review.remarks ? { remarks: review.remarks } : {}),
    });
    onRevisionApplied(review.chapterId);
    setRevisionReview(null);
    showSuccess(`Применены выборочные правки: ${selected.length} из ${review.patches.length}`);
  };

  /** Вариант A: оригинал остаётся, отказ фиксируется в провенансе. */
  const handleKeepRevision = () => {
    const review = revisionReview;
    if (review && !guardRevisionApply(review, { text: false })) return;
    if (review) {
      const delta =
        review.before && review.after ? qualityDelta(review.before, review.after) : null;
      useBookStore.getState().setRevisionOutcome(review.chapterId, {
        ...(delta ? { before: delta.before, after: delta.after, verdict: delta.verdict } : { verdict: 'parity' }),
        at: Date.now(),
        choice: 'original',
        ...(review.patches ? { patches: { total: review.patches.length, applied: 0 } } : {}),
        // Ревизию отклонили целиком: ни одно замечание не привело к принятому
        // тексту, поэтому доля принятых по агентам — ноль.
        ...(review.remarks
          ? {
              remarks: Object.fromEntries(
                Object.entries(review.remarks).map(([agentId, stats]) => [
                  agentId,
                  { offered: stats.offered, accepted: 0 },
                ])
              ) as RevisionRemarkBreakdown,
            }
          : {}),
      });
    }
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
    if (!guardRevisionApply(review, { text: false })) return;
    const chapter = resolveApplyChapter(currentBook, review.chapterId);
    if (!chapter?.content) {
      showError(targetChapterMissingMessage('Мастер ревизии'));
      return;
    }
    if (
      !ctx.checkKeyBeforeRun(
        currentBook ? resolveRunStages(currentBook).find(stage => stage.agentId === 'reviser') : undefined
      )
    )
      return;
    if (ctx.isBusy) {
      showInfo('Запуск уже идёт — дождитесь ответа.');
      return;
    }
    ctx.setIsBusy(true);
    ctx.setBusyAgentName('Мастер ревизии…');
    try {
      const outcome = await runReviser(
        currentBook,
        chapter.number,
        chapter.content,
        lastSummaryRef.current || review.passport || '',
        ctx.streamHandler,
        undefined,
        { mode: 'full' }
      );
      if (!outcome.text.trim()) {
        showError(ctx.emptyOutputMessage('Мастер ревизии'));
        return;
      }
      // Пока модель переписывала, могли принять прошлую ревизию или правку:
      // показывать результат по устаревшему тексту нельзя.
      const latest =
        useBookStore.getState().currentBook?.chapters.find(item => item.id === review.chapterId)
          ?.content ?? '';
      if (latest !== chapter.content) {
        showInfo('Текст главы изменился во время переписывания — результат не показан.');
        return;
      }
      setRevisionReview({
        bookId: currentBook.id,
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

  // Всплывать над другой книгой стейт не должен: сессионное поле одно на
  // вкладку, а решение относится к конкретной книге.
  const visibleReview =
    revisionReview && currentBook && revisionReview.bookId === currentBook.id
      ? revisionReview
      : null;

  return {
    revisionReview: visibleReview,
    setRevisionReview,
    qualityGateAsk,
    resolveQualityGate,
    handleRunReviser,
    handleAcceptRevision,
    handleKeepRevision,
    handleApplySelectedPatches,
    handleFullRewrite,
  };
}
