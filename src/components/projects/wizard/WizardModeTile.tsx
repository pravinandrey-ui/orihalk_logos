import { Bot, Hand, PenLine, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { WizardTile } from './WizardTile';
import { WizardOptionSegments } from './WizardOptionSegments';
import { WIZARD_MODES, type WizardMode } from './wizardMode';

const MODE_ICONS: Record<WizardMode, LucideIcon> = {
  ai: Bot,
  assist: Users,
  self: PenLine,
};

/**
 * Плитка режима работы: «ИИ пишет» / «Помощники» / «Я пишу сам».
 *
 * Три равных сегмента вместо вертикального списка из трёх карточек: список был
 * вдвое выше соседней плитки «Тип произведения», и строка сетки выглядела
 * сломанной. Подсказка выбранного режима — одна строка под сегментами.
 *
 * Режим задаёт **стартовый** состав этапов, а не запрет: состав остаётся
 * редактируемым в плитке «Этапы» на шаге «Как работают агенты».
 */
export function WizardModeTile({
  mode,
  onChange,
  span = 1,
}: {
  mode: WizardMode;
  onChange: (mode: WizardMode) => void;
  span?: 1 | 2;
}) {
  const active = WIZARD_MODES.find(item => item.id === mode);
  return (
    <WizardTile
      icon={Hand}
      title="Режим работы"
      summary={active?.label}
      span={span}
      collapsible={false}
      testId="wizard-tile-mode"
    >
      <WizardOptionSegments<WizardMode>
        value={mode}
        onChange={onChange}
        ariaLabel="Режим работы"
        testIdPrefix="wizard-mode"
        hint={active?.hint}
        options={WIZARD_MODES.map(item => ({
          id: item.id,
          label: item.label,
          icon: MODE_ICONS[item.id],
        }))}
      />
    </WizardTile>
  );
}
