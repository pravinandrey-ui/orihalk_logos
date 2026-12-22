import { Bot, Hand, PenLine, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { WizardTile } from './WizardTile';
import { WizardOptionSegments } from './WizardOptionSegments';
import { availableWizardModes, type WizardMode } from './wizardMode';
import { useInterfaceMode } from '../../../hooks/useInterfaceMode';

const MODE_ICONS: Record<WizardMode, LucideIcon> = {
  ai: Bot,
  assist: Users,
  self: PenLine,
};

/**
 * Плитка режима работы: «Я пишу сам» / «Мне помогает ИИ» / «ИИ пишет».
 *
 * Три равных сегмента вместо вертикального списка из трёх карточек: список был
 * вдвое выше соседней плитки «Тип произведения», и строка сетки выглядела
 * сломанной. Подсказка выбранного режима — под сегментами; у авторского режима
 * стоит спокойная отметка «Рекомендуется».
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
  const { showAi } = useInterfaceMode();
  const modes = availableWizardModes(showAi);
  const active = modes.find(item => item.id === mode) ?? modes[0];

  // Без ИИ не предлагаем режимы помощников вообще: одна спокойная подпись
  // вместо трёх сегментов, из которых два вели бы к несуществующему прогону.
  if (!showAi) {
    return (
      <WizardTile
        icon={Hand}
        title="Режим работы"
        summary="Я пишу сам"
        span={span}
        collapsible={false}
        testId="wizard-tile-mode"
      >
        <p className="text-2xs leading-snug text-muted-foreground">
          Я пишу сам — помощники не подключены.
        </p>
      </WizardTile>
    );
  }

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
        hint={
          active ? (
            <>
              {active.recommended && (
                <span
                  data-testid="wizard-mode-recommended"
                  className="mr-1 inline-flex items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold text-primary"
                >
                  Рекомендуется
                </span>
              )}{' '}
              {active.hint}
            </>
          ) : undefined
        }
        options={modes.map(item => ({
          id: item.id,
          label: item.label,
          icon: MODE_ICONS[item.id],
        }))}
      />
    </WizardTile>
  );
}
