import React from 'react';
import {
  Monitor,
  Moon,
  Palette,
  Smartphone,
  Sun,
  Wand2,
} from 'lucide-react';
import { SegmentedControl } from '../ui/segmented-control';
import { useThemeStore, type Theme } from '../../stores/useThemeStore';
import { useUiDensity } from '../../hooks/useUiDensity';
import type { DensityPreference } from '../../utils/uiDensity';

const THEME_OPTIONS: Array<{ id: Theme; label: string; icon: React.ReactNode }> = [
  { id: 'light', label: 'Светлая', icon: <Sun className="h-3.5 w-3.5" /> },
  { id: 'dark', label: 'Тёмная', icon: <Moon className="h-3.5 w-3.5" /> },
  { id: 'depth', label: 'Глубина', icon: <Palette className="h-3.5 w-3.5" /> },
];

const DENSITY_OPTIONS: Array<{ id: DensityPreference; label: string; icon: React.ReactNode }> = [
  { id: 'auto', label: 'Авто', icon: <Wand2 className="h-3.5 w-3.5" /> },
  { id: 'full', label: 'Полная', icon: <Monitor className="h-3.5 w-3.5" /> },
  { id: 'compact', label: 'Компактная', icon: <Smartphone className="h-3.5 w-3.5" /> },
];

/**
 * «Оформление» в Настройках → Интерфейс: тема и плотность интерфейса.
 *
 * Раньше тема жила только в меню книги и настроек — там остаётся быстрый
 * тумблер, а здесь полный и подписанный выбор. Пишется через
 * `useThemeStore.setTheme`: он же применяет тему и сохраняет её в хранилище,
 * поэтому второго пути записи нет.
 *
 * **Плотность** — не тема: она переключает раскладку (одна строка шапки,
 * нижние вкладки, листы вместо диалогов). `Авто` следует ширине экрана
 * (`utils/uiDensity.ts`), `Полная`/`Компактная` — явный выбор пользователя,
 * например «компактно» на большом экране или «полно» на планшете.
 */
export const AppearanceCard: React.FC = () => {
  const theme = useThemeStore(state => state.theme);
  const setTheme = useThemeStore(state => state.setTheme);
  const { preference, setPreference } = useUiDensity();

  return (
    <section
      data-testid="appearance-settings"
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <Palette className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Оформление</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Тема (светлая, тёмная или «Глубина») и плотность применяются сразу и сохраняются на этом устройстве.
          </p>
        </div>
      </header>

      <div className="mt-4 space-y-1.5">
        <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Тема
        </span>
        <SegmentedControl
          value={theme}
          onChange={setTheme}
          options={THEME_OPTIONS}
          ariaLabel="Тема оформления"
          size="sm"
          fill
          testId="appearance-theme"
        />
      </div>

      <div className="mt-4 space-y-1.5">
        <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Плотность интерфейса
        </span>
        <SegmentedControl
          value={preference}
          onChange={setPreference}
          options={DENSITY_OPTIONS}
          ariaLabel="Плотность интерфейса"
          size="sm"
          fill
          testId="appearance-density"
        />
        <p className="text-2xs leading-relaxed text-muted-foreground">
          «Авто» — телефон получает одну строку шапки и нижние вкладки, планшет и
          компьютер — полную раскладку.
        </p>
      </div>
    </section>
  );
};
