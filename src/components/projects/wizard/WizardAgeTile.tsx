import type { FC } from 'react';
import { Users } from 'lucide-react';
import { WizardTile } from './WizardTile';
import { WizardOptionSegments } from './WizardOptionSegments';
import { AUDIENCE_AGE_OPTIONS } from '../../../data/audienceOptions';
import type { TargetAudienceAge } from '../../../types/book';
import { STATUS_UNSET } from './wizardStatus';

/**
 * Плитка «Возрастная категория» — короткий выбор из четырёх вариантов.
 *
 * Сегменты, а не селект: перечень короткий (`docs/DESIGN_SYSTEM.md`: до пяти
 * вариантов — чипы и сегменты, диалог дороже выбора). Подписи короткие
 * (`shortLabel`), полная («Юношеская (YA)») — в `title`: она уходит в промпт, но
 * в сегменте не влезала и обрезалась.
 *
 * Сводка — **значение**: это закрытый выбор, и в свёрнутой плитке иначе не видно,
 * что выбрано. Не выбрано — общий статус «Не задано».
 */
export const WizardAgeTile: FC<{
  age: TargetAudienceAge | undefined;
  onChange: (age: TargetAudienceAge) => void;
  span?: 1 | 2;
}> = ({ age, onChange, span = 1 }) => {
  const active = AUDIENCE_AGE_OPTIONS.find(option => option.value === age);
  return (
    <WizardTile
      icon={Users}
      title="Возрастная категория"
      summary={active ? active.label : STATUS_UNSET}
      span={span}
      collapsible={false}
      testId="wizard-tile-age"
    >
      <WizardOptionSegments<TargetAudienceAge>
        value={age ?? null}
        onChange={onChange}
        ariaLabel="Возрастная категория"
        testIdPrefix="wizard-age"
        options={AUDIENCE_AGE_OPTIONS.map(option => ({
          id: option.value,
          label: option.shortLabel,
          title: option.label,
        }))}
      />
    </WizardTile>
  );
};
