import { useState } from 'react';
import type { ContinuityCheckResult, CritiqueResult, ExtractedEntityDiff } from '../../types/agent';
import type { ChapterMeta } from '../../agents/runner/chapterMetaAgent';
import type { RejectedDiffRecord } from '../../types/revision';

/**
 * Результаты одиночных агентов и открытые по ним диалоги.
 *
 * Вынесено из `useAgentRuns` по бюджету файла, и это честный шов: здесь только
 * состояние сессии (что агент вернул и какой диалог открыт), правил записи книги
 * нет — сами обработчики остаются в `useAgentRuns`.
 *
 * `critiqueChapterId`, `entityDiffChapterId`, `continuityChapterId` — не
 * косметика: замечания и дифф принадлежат главе, по которой получены. Автор
 * может переключить главу, пока агент работает (диалог модальный, но дерево
 * глав — нет), поэтому «для какой главы создано» едет в состоянии результата, а
 * не берётся из активной главы в момент применения.
 */
export function useAgentRunState() {
  const [entityDiff, setEntityDiff] = useState<ExtractedEntityDiff | null>(null);
  /** Глава, по которой получен дифф «Мира» (цель применения). */
  const [entityDiffChapterId, setEntityDiffChapterId] = useState<string | null>(null);
  // Записи «Мира» без дословной цитаты: в дифф не попали, но диалог их покажет —
  // автор решает сам, брать ли факт на себя.
  const [entityRejected, setEntityRejected] = useState<RejectedDiffRecord[]>([]);
  const [isDiffOpen, setIsDiffOpen] = useState(false);
  /**
   * Паспорт главы из ответа «Мира» ждёт вместе с диффом.
   *
   * Раньше он писался сразу, и «Отмена» в диалоге диффа отменяла записи Библии,
   * но не паспорт — диалог обещал одно, а делал два. Теперь паспорт применяется
   * тем же действием, что и дифф, и закрытие диалога его выбрасывает.
   */
  const [pendingWorldPassport, setPendingWorldPassport] = useState<{
    chapterId: string;
    chapterNumber: number;
    meta: ChapterMeta;
  } | null>(null);
  const [continuityResult, setContinuityResult] = useState<ContinuityCheckResult | null>(null);
  /** Глава, по которой получены замечания непрерывности (цель ревизии). */
  const [continuityChapterId, setContinuityChapterId] = useState<string | null>(null);
  const [isContinuityOpen, setIsContinuityOpen] = useState(false);
  const [critiqueResult, setCritiqueResult] = useState<CritiqueResult | null>(null);
  /** Версия текста, по которой получена критика: оценка «до» не должна быть чужой. */
  const [critiqueTextUpdatedAt, setCritiqueTextUpdatedAt] = useState<number | null>(null);
  const [betaFeedback, setBetaFeedback] = useState<string | null>(null);
  /** Глава, по которой получен отзыв бета-читателя (цель ревизии). */
  const [betaChapterId, setBetaChapterId] = useState<string | null>(null);
  const [isCriticOpen, setIsCriticOpen] = useState(false);
  const [critiqueChapterId, setCritiqueChapterId] = useState<string | null>(null);

  return {
    entityDiff,
    setEntityDiff,
    entityDiffChapterId,
    setEntityDiffChapterId,
    entityRejected,
    setEntityRejected,
    pendingWorldPassport,
    setPendingWorldPassport,
    isDiffOpen,
    setIsDiffOpen,
    continuityResult,
    setContinuityResult,
    continuityChapterId,
    setContinuityChapterId,
    isContinuityOpen,
    setIsContinuityOpen,
    critiqueResult,
    setCritiqueResult,
    critiqueTextUpdatedAt,
    setCritiqueTextUpdatedAt,
    betaFeedback,
    setBetaFeedback,
    betaChapterId,
    setBetaChapterId,
    isCriticOpen,
    setIsCriticOpen,
    critiqueChapterId,
    setCritiqueChapterId,
  };
}
