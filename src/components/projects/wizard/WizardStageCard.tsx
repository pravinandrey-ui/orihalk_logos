import type { FC } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { GenerationStepId } from '../../../types/book';
import type { StageMode } from '../../../types/pipeline';
import { Button } from '../../ui/button';
import { STEP_TO_ICON } from '../setupWizardConfig';
import { STEP_LABELS } from '../../../data/generationSteps';
import { iconForStage } from '../../workspace/stageIcons';
import { StageModeControls } from './StageModeControls';

/**
 * Карточка этапа главы в мастере — одна клетка сетки шага «Этапы».
 *
 * Почему карточка, а не строка: этапов три–пять, и строго вертикальный список
 * растягивал шаг на два экрана. В сетке каждая клетка держит три факта —
 * «что за этап», «какой у него режим» и «чем он управляется» (порядок, удаление).
 * Порядок — иконками: подпись «выше/ниже» в узкой клетке уже не помещается.
 */
export interface WizardStageCardProps {
  step: GenerationStepId;
  /** Имя агента этапа (например, «Мастер прозы»). */
  agentName: string;
  mode: StageMode;
  chatId: string | undefined;
  /** «Мир» — последний этап: стрелки ему не нужны. */
  isWorld: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onModeChange: (mode: StageMode) => void;
  onChatChange: (chatId: string) => void;
}

export const WizardStageCard: FC<WizardStageCardProps> = ({
  step,
  agentName,
  mode,
  chatId,
  isWorld,
  canMoveUp,
  canMoveDown,
  onMove,
  onRemove,
  onModeChange,
  onChatChange,
}) => {
  const Icon = iconForStage(STEP_TO_ICON[step]);
  const label = STEP_LABELS[step];

  return (
    <div
      data-testid={`wizard-step-row-${step}`}
      className="flex min-w-0 flex-col gap-2 rounded-2xl bg-zinc-50 p-2.5 dark:bg-zinc-800/40"
    >
      <div className="flex items-start gap-1.5">
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-2xs font-semibold text-zinc-800 dark:text-zinc-200">
            {label}
          </div>
          <div className="truncate text-2xs text-muted-foreground">{agentName}</div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {isWorld ? (
            <span
              data-testid="wizard-world-last-badge"
              className="rounded-full border border-success/25 bg-success/10 px-1.5 py-0.5 text-2xs font-semibold text-success dark:border-success/30 dark:bg-success/15"
            >
              последний
            </span>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onMove(-1)}
                disabled={!canMoveUp}
                aria-label={`Поднять этап «${label}»`}
                className="h-8 w-8 rounded-lg"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => onMove(1)}
                disabled={!canMoveDown}
                aria-label={`Опустить этап «${label}»`}
                className="h-8 w-8 rounded-lg"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={onRemove}
            aria-label={`Убрать этап «${label}»`}
            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-danger"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <StageModeControls
        mode={mode}
        onModeChange={onModeChange}
        chatId={chatId}
        onChatChange={onChatChange}
        className="sm:grid-cols-1"
      />
    </div>
  );
};
