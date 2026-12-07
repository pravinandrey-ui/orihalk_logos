import type { FC } from 'react';
import { PromptSetSelect } from '../../agents-config/PromptSetSelect';
import type { PromptSetId } from '../../../agents/prompts/sets/types';

/**
 * Тело плитки «Набор промптов» на шаге «Идея и стиль».
 *
 * Имя набора печатает **только сводка плитки**: шапка карточки повторяла его
 * второй раз, и один факт звучал двумя подписями. Здесь остаётся то, чего нет в
 * сводке: почему набор такой (жанр / сборник / готового нет), смена набора и
 * подпись-факт про этапы.
 *
 * Перехода к этапам здесь нет: ссылка «вперёд» обходила проверку обязательного
 * поля шага (`canProceed`) — именно так и получался прыжок через два шага без
 * названия. Вперёд ведёт только «Далее», а этапы живут на шаге «Как работают
 * агенты».
 */
export const WizardPromptSetCard: FC<{
  /** Действующий набор: жанровое умолчание или ручной выбор. */
  promptSetId: PromptSetId;
  /** Что нашлось по жанрам — «как по жанру» снимает переопределение. */
  autoDetectedSet?: PromptSetId;
  /** Сборник работает только на своём наборе. */
  locked: boolean;
  onSelectPromptSet: (setId: PromptSetId | null) => void;
}> = ({ promptSetId, autoDetectedSet, locked, onSelectPromptSet }) => (
  <div data-testid="wizard-prompt-set" className="space-y-2">
    <p className="text-2xs leading-snug text-muted-foreground">
      {locked
        ? 'Сборник идёт на своём наборе: его тексты держат дисциплину цикла рассказов.'
        : autoDetectedSet
          ? 'Тексты писателя, контролёра канона и критика настроены под жанр.'
          : 'Для этого жанра готового набора нет — работает базовый.'}
    </p>

    {!locked && (
      <PromptSetSelect
        value={promptSetId}
        // Выбор «как по жанру» — это снятие переопределения, а не запись.
        onChange={next => onSelectPromptSet(next === autoDetectedSet ? null : next)}
        ariaLabel="Набор промптов жанра"
        testId="wizard-prompt-set-select"
      />
    )}

    <p data-testid="wizard-prompt-set-stages-note" className="text-2xs leading-snug text-muted-foreground">
      Этапы главы настраиваются на шаге «Как работают агенты».
    </p>
  </div>
);
