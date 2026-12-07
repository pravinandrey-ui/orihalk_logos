import type { FC } from 'react';
import { Check, ShieldAlert } from 'lucide-react';
import { WizardTile } from './WizardTile';
import { chipClass } from '../../ui/selection';
import { CONTENT_WARNING_TAGS } from '../../../data/audienceOptions';
import { countLabel } from '../../../utils/pluralize';
import { STATUS_UNSET } from './wizardStatus';

/**
 * Плитка «Контент-предупреждения» — своя плитка вместо третьего поля «Аудитории».
 *
 * Возраст и предупреждения отвечают на разные вопросы («для кого» и «о чём
 * предупредить»), а ожидания читателя переехали в «Тон и пожелания»: одно поле
 * не должно жить в трёх разных местах. Чипы — тот же `chipClass`, что у жанров,
 * поэтому выбранное предупреждение выглядит как выбранный жанр.
 */
export const WizardWarningsTile: FC<{
  warnings: string[];
  onToggle: (tag: string) => void;
  span?: 1 | 2;
}> = ({ warnings, onToggle, span = 1 }) => (
  <WizardTile
    icon={ShieldAlert}
    title="Контент-предупреждения"
    summary={
      warnings.length > 0
        ? countLabel(warnings.length, ['предупреждение', 'предупреждения', 'предупреждений'])
        : STATUS_UNSET
    }
    span={span}
    collapsible={false}
    testId="wizard-tile-warnings"
  >
    <div className="flex flex-wrap gap-1.5">
      {CONTENT_WARNING_TAGS.map(tag => {
        const active = warnings.includes(tag);
        return (
          <button
            key={tag}
            type="button"
            onClick={() => onToggle(tag)}
            aria-pressed={active}
            data-testid={`content-warning-${tag}`}
            className={`${chipClass(active)} px-2.5 py-1`}
          >
            {active && <Check className="h-3.5 w-3.5 text-primary" />}
            {tag}
          </button>
        );
      })}
    </div>
  </WizardTile>
);
