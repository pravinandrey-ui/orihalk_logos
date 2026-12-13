import type { FC } from 'react';
import { Wand2 } from 'lucide-react';
import { WizardTile } from './WizardTile';
import { WizardPromptSetCard } from './WizardPromptSetCard';
import { PROMPT_SET_LABELS, type PromptSetId } from '../../../agents/prompts/sets/types';

/**
 * Плитка «Набор промптов» — одно имя на один факт.
 *
 * Сводка — **название набора** (`PROMPT_SET_LABELS`): это решение, которое здесь
 * принимают, и оно не должно усекаться («…» скрывал как раз различие наборов).
 * Второй копии имени в теле нет: там пояснение, селект «Сменить» и подпись, где
 * живут этапы.
 */
export const GenreProfileTile: FC<{
  promptSetId: PromptSetId;
  autoDetectedSet?: PromptSetId;
  locked: boolean;
  onSelectPromptSet: (setId: PromptSetId | null) => void;
}> = props => (
  <WizardTile
    icon={Wand2}
    title="Набор промптов"
    summary={PROMPT_SET_LABELS[props.promptSetId]}
    summaryTestId="wizard-prompt-set-label"
    span={1}
    collapsible={false}
    testId="wizard-genre-profile-tile"
  >
    <WizardPromptSetCard {...props} />
  </WizardTile>
);
