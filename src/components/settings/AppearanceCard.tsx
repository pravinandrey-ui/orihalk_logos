// icon-allow-file: CONFIRM отмечает выбранную тему и выбранную плотность — один смысл «выбрано»
import React from 'react';
import { Palette } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { CONFIRM } from '../icons/semantics';
import { useThemeStore, type Theme } from '../../stores/useThemeStore';
import { useUiDensity } from '../../hooks/useUiDensity';
import type { DensityPreference } from '../../utils/uiDensity';
import { cn } from '@/lib/utils';
import {
  INTERFACE_SCALES,
  readInterfaceScale,
  saveInterfaceScale,
  type InterfaceScale,
} from '../../utils/interfaceScale';

const THEME_OPTIONS: Array<{ id: Theme; label: string; hint: string }> = [
  { id: 'light', label: 'Светлая', hint: 'Нейтральный белый' },
  { id: 'paper', label: 'Бумага', hint: 'Тёплая страница' },
  { id: 'contrast', label: 'Контраст', hint: 'Максимальная чёткость' },
  { id: 'dark', label: 'Тёмная', hint: 'Спокойный вечер' },
  { id: 'slate', label: 'Графит', hint: 'Холодный графит' },
  { id: 'depth', label: 'Глубина', hint: 'Тёмный синий материал' },
];

const DENSITY_OPTIONS: Array<{ id: DensityPreference; label: string; hint: string }> = [
  { id: 'auto', label: 'Авто', hint: 'По ширине экрана' },
  { id: 'full', label: 'Полная', hint: 'Колонки и панели' },
  { id: 'compact', label: 'Компактная', hint: 'Одна строка и листы' },
];

function ThemeSwatch({ id }: { id: Theme }) {
  return (
    <span
      aria-hidden
      data-swatch={id}
      className="theme-swatch flex h-16 w-full flex-col justify-between rounded-lg border p-2"
    >
      <span className="flex items-center gap-1.5">
        <span className="theme-swatch-accent h-2.5 w-2.5 rounded-full" />
        <span className="h-1.5 w-12 rounded-full bg-current opacity-25" />
      </span>
      <span className="space-y-1">
        <span className="block h-1.5 w-full rounded-full bg-current opacity-20" />
        <span className="block h-1.5 w-4/5 rounded-full bg-current opacity-15" />
        <span className="block h-1.5 w-3/5 rounded-full bg-current opacity-10" />
      </span>
    </span>
  );
}

/**
 * «Вид и чтение»: тема, масштаб и плотность.
 *
 * Вместо трёх одинаковых сегментных полос — витрина тем с миниатюрами и две
 * спокойные строки настроек: масштаб выбирается из списка, плотность — тремя
 * небольшими карточками. Всё применяется сразу и сохраняется на устройстве.
 */
export const AppearanceCard: React.FC<{ part?: 'all' | 'theme' | 'layout' }> = ({
  part = 'all',
}) => {
  const theme = useThemeStore(state => state.theme);
  const setTheme = useThemeStore(state => state.setTheme);
  const { preference, setPreference } = useUiDensity();
  const [scale, setScale] = React.useState<InterfaceScale>(() => readInterfaceScale());
  const showTheme = part !== 'layout';
  const showLayout = part !== 'theme';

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
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
            {part === 'theme' ? 'Тема' : part === 'layout' ? 'Раскладка и масштаб' : 'Вид и чтение'}
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {part === 'theme'
              ? 'Тема применяется сразу и сохраняется на этом устройстве.'
              : part === 'layout'
                ? 'Масштаб и плотность применяются сразу и сохраняются на этом устройстве.'
                : 'Тема, масштаб и плотность применяются сразу и сохраняются на этом устройстве.'}
          </p>
        </div>
      </header>

      {showTheme && (
      <div className="mt-4 space-y-2">
        <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Тема
        </span>
        <div
          role="group"
          aria-label="Тема оформления"
          data-testid="appearance-theme"
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {THEME_OPTIONS.map(option => {
            const active = option.id === theme;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => setTheme(option.id)}
                data-testid={`appearance-theme-${option.id}`}
                className={cn(
                  'group flex min-w-0 flex-col gap-1.5 rounded-xl border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                  active
                    ? 'border-primary/50 bg-muted/60 shadow-sm'
                    : 'border-border bg-card hover:border-primary/30 hover:bg-muted/30'
                )}
              >
                <ThemeSwatch id={option.id} />
                <span className="flex items-center justify-between gap-1 px-0.5">
                  <span className="min-w-0">
                    <span className="block truncate text-2xs font-semibold text-foreground">
                      {option.label}
                    </span>
                    <span className="block truncate text-2xs font-normal text-muted-foreground">
                      {option.hint}
                    </span>
                  </span>
                  {active && <CONFIRM className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      )}

      {showLayout && (
      <div
        data-testid="appearance-layout"
        className="mt-5 divide-y divide-border rounded-xl border border-border bg-card"
      >
        <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-foreground">Масштаб интерфейса</div>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
              Увеличивает или уменьшает весь интерфейс целиком.
            </p>
          </div>
          <Select
            value={String(scale)}
            onValueChange={next => {
              const value = Number(next) as InterfaceScale;
              setScale(value);
              saveInterfaceScale(value);
            }}
          >
            <SelectTrigger
              aria-label="Масштаб интерфейса"
              data-testid="appearance-scale"
              className="h-9 w-28 shrink-0 rounded-xl text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {INTERFACE_SCALES.map(value => (
                <SelectItem
                  key={value}
                  value={String(value)}
                  data-testid={`interface-scale-${Math.round(value * 100)}`}
                  className="text-xs"
                >
                  {Math.round(value * 100)}%
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2 p-3">
          <div>
            <div className="text-xs font-semibold text-foreground">Плотность интерфейса</div>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
              «Авто» следует ширине экрана: телефон получает нижние вкладки, компьютер — колонки.
            </p>
          </div>
          <div
            role="group"
            aria-label="Плотность интерфейса"
            data-testid="appearance-density"
            className="grid grid-cols-1 gap-1.5 sm:grid-cols-3"
          >
            {DENSITY_OPTIONS.map(option => {
              const active = option.id === preference;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPreference(option.id)}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                    active
                      ? 'border-primary/40 bg-muted/60'
                      : 'border-border bg-card hover:border-primary/25 hover:bg-muted/30'
                  )}
                >
                  <span className="flex items-center justify-between gap-1 text-2xs font-semibold text-foreground">
                    {option.label}
                    {active && <CONFIRM className="h-3 w-3 text-primary" />}
                  </span>
                  <span className="mt-0.5 block text-2xs font-normal text-muted-foreground">
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      )}
    </section>
  );
};
