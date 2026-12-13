import type { FC } from 'react';
import { Feather } from 'lucide-react';
import { WizardTile } from './WizardTile';
import { CounterTextarea } from '../../ui/counter-textarea';
import { EXPECTATION_MAX, TONE_MAX } from '../../../data/fieldLimits';
import { statusOf } from './wizardStatus';

/**
 * Плитка «Тон и пожелания»: голос книги и ожидания читателя — два поля одного
 * решения, поэтому и одна плитка.
 *
 * Сводка — **статус**, а не текст: значение уже видно в поле, и его копия в
 * шапке только дублировала ввод (`docs/DESIGN_SYSTEM.md`, «сводка = статус или
 * значение»). Пределы — из `data/fieldLimits.ts`: тон 200 (столько берёт промпт
 * обложки), ожидания 400 (столько просит промпт анализа).
 */
export const WizardToneTile: FC<{
  tone: string;
  onToneChange: (value: string) => void;
  expectation: string;
  onExpectationChange: (value: string) => void;
  span?: 1 | 2;
}> = ({ tone, onToneChange, expectation, onExpectationChange, span = 1 }) => (
  <WizardTile
    icon={Feather}
    title="Тон и пожелания"
    summary={statusOf(tone.trim().length > 0 || expectation.trim().length > 0)}
    span={span}
    collapsible={false}
    testId="wizard-tile-tone"
  >
    <CounterTextarea
      label="Тон и пожелания"
      value={tone}
      onValueChange={onToneChange}
      maxLength={TONE_MAX}
      rows={2}
      testId="wizard-tone-input"
      placeholder="Например: короткие рубленые фразы, ирония героя, упор на звуки и запахи"
    />
    <CounterTextarea
      label="Ожидания читателя"
      value={expectation}
      onValueChange={onExpectationChange}
      maxLength={EXPECTATION_MAX}
      rows={2}
      testId="wizard-expectation-input"
      placeholder="Например: динамичный сюжет, эмоциональная доставка, светлый финал"
    />
  </WizardTile>
);
