import React from 'react';
import { ChevronLeft, ChevronRight, Loader2, Rocket } from 'lucide-react';
import { Button } from '../../ui/button';
import type { BookForm, BookKind } from '../../../types/book';
import { finishButtonLabel } from '../setupWizardConfig';

interface Props {
  step: number;
  isLast: boolean;
  isCreating: boolean;
  /** Можно ли идти дальше: то же правило, что у кнопки «Далее». */
  canProceed: boolean;
  /**
   * Можно ли завершить мастер: название заполнено **и** в пайплайне есть хотя бы
   * один этап (`canFinishWizard`). Одно правило на подвал и на `finishWizard`.
   */
  canFinish: boolean;
  kind: BookKind;
  form?: BookForm;
  /** Мастер открыт поверх книги-черновика: книга уже есть, её надо завершить. */
  resuming?: boolean;
  onBack: () => void;
  onNext: () => void;
  onFinish: () => void;
}

/**
 * Подвал мастера: «Назад», счётчик шагов и единственная кнопка вперёд.
 *
 * Вынесен из `SetupWizard`, чтобы файл мастера не рос: здесь только навигация,
 * ни одно решение о данных шага не принимается. Подпись финальной кнопки —
 * из `setupWizardConfig.finishButtonLabel` (одно правило на мастер).
 */
export const WizardFooter: React.FC<Props> = ({
  step,
  isLast,
  isCreating,
  canProceed,
  canFinish,
  kind,
  form,
  resuming = false,
  onBack,
  onNext,
  onFinish,
}) => (
  <div className="flex w-full flex-col gap-3">
    <div className="flex w-full flex-wrap items-center justify-between gap-3 [&>button]:shrink-0">
      <Button
        variant="ghost"
        onClick={onBack}
        disabled={step === 0 || isCreating}
        className="gap-1 rounded-xl text-xs text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200"
      >
        <ChevronLeft className="w-3.5 h-3.5" /> Назад
      </Button>

      {/* Счётчик шага живёт в одном месте — бейдже `WizardStepper`. Здесь только
          распорка: второй «Шаг N из M» в подвале повторял тот же факт строкой. */}
      <div className="min-w-0 flex-1" />

      {isLast ? (
        <Button
          onClick={onFinish}
          disabled={isCreating || !canFinish}
          data-testid="wizard-finish"
          className="gap-1.5 rounded-xl bg-primary px-5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          {isCreating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Rocket className="w-3.5 h-3.5" />
          )}
          {finishButtonLabel(kind, isCreating, resuming, form)}
        </Button>
      ) : (
        <Button
          onClick={onNext}
          disabled={!canProceed}
          className="gap-1.5 rounded-xl bg-primary text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          Далее <ChevronRight className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  </div>
);
