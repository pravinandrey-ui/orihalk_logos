import React from 'react';
import {
  BookMarked,
  ExternalLink,
  Flag,
  Pencil,
  Play,
  ShieldQuestion,
  Star,
} from 'lucide-react';
import { emitAppCommand } from '../../utils/commandBus';
import { resolveRunPauseKind } from '../../utils/runTitle';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';

export interface RunPauseActionParams {
  continuous: ContinuousGenerationController;
  onOpenMonitor: () => void;
  onOpenFinale: () => void;
  onOpenExternal: () => void;
}

export interface RunPauseAction {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
}

/**
 * Единственное действие паузы — одно на полосу прогона и HUD zen-режима.
 *
 * Раньше эту функцию знал только `RunDock`, а капсула в фокусе показывала одну
 * подпись: в zen-режиме автор видел «жду решения», но не мог его принять.
 * Резолвер один (`resolveRunPauseKind`), поэтому «что сейчас главное» не может
 * разойтись между поверхностями.
 */
export function resolveRunPauseAction(params: RunPauseActionParams): RunPauseAction | null {
  const { continuous, onOpenMonitor, onOpenFinale, onOpenExternal } = params;
  const kind = resolveRunPauseKind({
    pendingCritique: continuous.pendingCritique,
    pendingQualityGate: continuous.pendingQualityGate,
    pendingChapterMeta: continuous.pendingChapterMeta,
    pendingIdeas: continuous.pendingIdeas,
    pendingPlan: continuous.pendingPlan,
    awaitingContinue: continuous.awaitingContinue,
    pendingFinale: continuous.pendingFinale,
    pendingExternalStage: continuous.pendingExternalStage,
    chapterNumber: continuous.progress?.chapterNumber ?? null,
  });

  switch (kind) {
    case 'critique':
      return { label: 'Выбрать', icon: <Star className="h-3.5 w-3.5" />, onClick: onOpenMonitor };
    case 'qualityGate':
      return {
        label: 'Оценить',
        icon: <ShieldQuestion className="h-3.5 w-3.5" />,
        onClick: onOpenMonitor,
      };
    case 'chapterMeta': {
      const chapterId = continuous.pendingChapterMeta!.chapterId;
      return {
        label: 'Собрать',
        icon: <BookMarked className="h-3.5 w-3.5" />,
        onClick: () => emitAppCommand({ type: 'open-chapter-meta-chat', chapterId }),
      };
    }
    case 'ideas':
      return {
        label: 'Выбрать идеи',
        icon: <Star className="h-3.5 w-3.5" />,
        onClick: onOpenMonitor,
      };
    case 'plan':
      return { label: 'Проверить план', icon: <Pencil className="h-3.5 w-3.5" />, onClick: onOpenMonitor };
    case 'continue':
      return {
        label: 'Дальше',
        icon: <Play className="h-3.5 w-3.5" />,
        onClick: () => continuous.continueRun(),
      };
    case 'finale':
      return { label: 'Спланировать финал', icon: <Flag className="h-3.5 w-3.5" />, onClick: onOpenFinale };
    case 'external':
      return {
        label: 'Открыть чат',
        icon: <ExternalLink className="h-3.5 w-3.5" />,
        onClick: onOpenExternal,
      };
    default:
      return null;
  }
}
