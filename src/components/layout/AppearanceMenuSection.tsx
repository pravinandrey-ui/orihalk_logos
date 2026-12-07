import React from 'react';
import { Moon, SlidersHorizontal, Sun } from 'lucide-react';
import { Switch } from '../ui/switch';
import { SegmentedControl } from '../ui/segmented-control';
import { useThemeStore } from '../../stores/useThemeStore';
import { useUiMode } from '../../hooks/useUiMode';
import { useUiDensity } from '../../hooks/useUiDensity';
import type { DensityPreference } from '../../utils/uiDensity';
import { modeLabel } from '../../utils/uiMode';

/**
 * Раздел «Оформление» в меню профиля — три тумблера-строки.
 *
 * Раньше тема была пунктом меню («Тёмная тема · вкл.»), а режим интерфейса —
 * отдельным блоком с двумя пунктами и галочкой: две точки входа и два языка для
 * одной и той же привычки устройства. Теперь один раздел с тремя осями:
 *
 *  - **тема** (`useThemeStore`) — вкл/выкл тёмной;
 *  - **режим** (`useUiMode`) — экспертный режим: мастерская и тонкости;
 *  - **раскладка** (`useUiDensity`) — `auto | compact | full` тремя сегментами.
 *
 * Это быстрый доступ: полный подписанный выбор остаётся в
 * «Настройках → Интерфейс» (`AppearanceCard`). Оба места пишут в те же сторы,
 * поэтому второго пути записи нет.
 *
 * Строки — не `DropdownMenuItem`: пункт меню закрывает список на выборе, а
 * тумблер должен переключаться на месте и оставаться видимым.
 */

const DENSITY_OPTIONS: Array<{ id: DensityPreference; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: 'compact', label: 'Телефон' },
  { id: 'full', label: 'Компьютер' },
];

interface ToggleRowProps {
  label: string;
  hint?: string;
  icon: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  testId: string;
  switchLabel: string;
}

const ToggleRow: React.FC<ToggleRowProps> = ({
  label,
  hint,
  icon,
  checked,
  onCheckedChange,
  testId,
  switchLabel,
}) => (
  <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5" data-testid={testId}>
    <span className="shrink-0 text-muted-foreground dark:text-muted-foreground">{icon}</span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium text-zinc-800 dark:text-zinc-100">
        {label}
      </span>
      {hint && (
        <span className="block truncate text-2xs text-muted-foreground">{hint}</span>
      )}
    </span>
    <Switch checked={checked} onCheckedChange={onCheckedChange} aria-label={switchLabel} />
  </div>
);

export const AppearanceMenuSection: React.FC = () => {
  const theme = useThemeStore(state => state.theme);
  const setTheme = useThemeStore(state => state.setTheme);
  const { isExpert, setMode } = useUiMode();
  const { preference, setPreference } = useUiDensity();

  const dark = theme === 'dark';

  return (
    <div className="space-y-0.5" data-testid="header-appearance">
      <ToggleRow
        testId="header-theme-toggle"
        icon={dark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        label={dark ? 'Тёмная тема' : 'Светлая тема'}
        checked={dark}
        onCheckedChange={checked => setTheme(checked ? 'dark' : 'light')}
        switchLabel={dark ? 'Тёмная тема' : 'Светлая тема'}
      />

      {/* Подпись показывает **текущий** режим: «выключено» у тумблера «экспертный
          режим» читалось как неизвестность («так какой сейчас?»). `aria-label`
          тумблера остаётся «Экспертный режим» — это его имя, а не значение. */}
      <ToggleRow
        testId="header-ui-mode"
        icon={<SlidersHorizontal className="h-4 w-4" />}
        label={modeLabel(isExpert ? 'expert' : 'simple')}
        hint="мастерская и тонкости"
        checked={isExpert}
        onCheckedChange={checked => setMode(checked ? 'expert' : 'simple')}
        switchLabel="Экспертный режим"
      />

      <div className="px-2 py-1.5" data-testid="header-layout">
        <span className="mb-1 block text-2xs font-normal text-muted-foreground">Раскладка</span>
        <SegmentedControl
          value={preference}
          onChange={setPreference}
          options={DENSITY_OPTIONS}
          ariaLabel="Раскладка интерфейса"
          size="xxs"
          fill
          testId="header-layout-segments"
        />
      </div>
    </div>
  );
};
