import React from 'react';
import { SegmentedControl } from '../ui/segmented-control';
import { useThemeStore, type Theme } from '../../stores/useThemeStore';
import { useUiDensity } from '../../hooks/useUiDensity';
import type { DensityPreference } from '../../utils/uiDensity';

/**
 * Раздел «Оформление» в меню профиля — две строки-переключателя.
 *
 * Тема теперь трёхзначная: светлая, тёмная и «Глубина». Это быстрый доступ;
 * полный подписанный выбор остаётся в «Настройках → Интерфейс» (`AppearanceCard`).
 * Оба места пишут в те же сторы, поэтому второго пути записи нет.
 *
 * Строки — не `DropdownMenuItem`: пункт меню закрывает список на выборе, а
 * сегменты должны переключаться на месте и оставаться видимыми.
 */

const THEME_OPTIONS: Array<{ id: Theme; label: string }> = [
  { id: 'light', label: 'Светлая' },
  { id: 'dark', label: 'Тёмная' },
  { id: 'depth', label: 'Глубина' },
];

const DENSITY_OPTIONS: Array<{ id: DensityPreference; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: 'compact', label: 'Телефон' },
  { id: 'full', label: 'Компьютер' },
];

export const AppearanceMenuSection: React.FC = () => {
  const theme = useThemeStore(state => state.theme);
  const setTheme = useThemeStore(state => state.setTheme);
  const { preference, setPreference } = useUiDensity();

  return (
    <div className="space-y-0.5" data-testid="header-appearance">
      <div className="px-2 py-1.5" data-testid="header-theme">
        <span className="mb-1 block text-2xs font-normal text-muted-foreground">Тема</span>
        <SegmentedControl
          value={theme}
          onChange={setTheme}
          options={THEME_OPTIONS}
          ariaLabel="Тема оформления"
          size="xxs"
          fill
          testId="header-theme-segments"
        />
      </div>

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
