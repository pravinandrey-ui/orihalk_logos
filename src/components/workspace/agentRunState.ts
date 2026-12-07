import { useState } from 'react';
import type { ContinuityCheckResult, CritiqueResult, ExtractedEntityDiff } from '../../types/agent';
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
  const [continuityResult, setContinuityResult] = useState<ContinuityCheckResult | null>(null);
  /** Глава, по которой получены замечания непрерывности (цель ревизии). */
  const [continuityChapterId, setContinuityChapterId] = useState<string | null>(null);
  const [isContinuityOpen, setIsContinuityOpen] = useState(false);
  const [critiqueResult, setCritiqueResult] = useState<CritiqueResult | null>(null);
  const [betaFeedback, setBetaFeedback] = useState<string | null>(null);
  const [isCriticOpen, setIsCriticOpen] = useState(false);
  const [critiqueChapterId, setCritiqueChapterId] = useState<string | null>(null);

  return {
    entityDiff,
    setEntityDiff,
    entityDiffChapterId,
    setEntityDiffChapterId,
    entityRejected,
    setEntityRejected,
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
    betaFeedback,
    setBetaFeedback,
    isCriticOpen,
    setIsCriticOpen,
    critiqueChapterId,
    setCritiqueChapterId,
  };
}
