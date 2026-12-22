import React from 'react';
import { Hash, Info } from 'lucide-react';
import { Checkbox } from '../ui/checkbox';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import {
  AUTHOR_SHEET_CHARS,
  COUNTER_FORMATS,
  COUNTER_FORMAT_LABELS,
  CounterFormat,
  formatGrouped,
  formatVolume,
} from '../../utils/volumeCounters';

/** Живой пример: объём, на котором видно все три счётчика. */
const PREVIEW_VOLUME = { words: 1234, chars: 7210 };

const FORMAT_HINTS: Record<CounterFormat, string> = {
  authorSheets: `Основной счётчик для книги — включён по умолчанию. Один авторский лист — ${formatGrouped(AUTHOR_SHEET_CHARS)} знаков с пробелами.`,
  charsWithSpaces: 'Издательская норма: знаки считаются вместе с пробелами. Включается вручную.',
  words: 'Привычная мера для черновика и западных площадок. Включается вручную.',
};

/**
 * Карточка «Счётчики объёма» в «Настройки → Интерфейс».
 *
 * Пишет в тот же `useVolumePrefsStore`, что и футер редактора: переключение здесь
 * сразу меняет подписи в рабочей зоне, дереве глав и аналитике. Раздел общий для
 * приложения, а не часть «Деталей»: настройка не относится к книге или агентам.
 */
export const VolumeCountersSettings: React.FC = () => {
  const formats = useVolumePrefsStore(state => state.formats);
  const toggleFormat = useVolumePrefsStore(state => state.toggleFormat);

  return (
    <section
      data-testid="volume-counters-settings"
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <Hash className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Счётчики объёма</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            По умолчанию показываются только авторские листы — основной счётчик.
            Знаки и слова можно включить дополнительно. Порядок всегда: авторские
            листы → знаки → слова.
          </p>
        </div>
      </header>

      <ul className="mt-4 space-y-1.5">
        {COUNTER_FORMATS.map(format => {
          const checked = formats.includes(format);
          const onlyOne = checked && formats.length === 1;
          return (
            <li key={format}>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2 py-2 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
                <Checkbox
                  checked={checked}
                  disabled={onlyOne}
                  onCheckedChange={() => toggleFormat(format)}
                  data-testid={`counter-toggle-${format}`}
                  className="mt-0.5"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                    {COUNTER_FORMAT_LABELS[format]}
                    {format === 'authorSheets' && (
                      <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-2xs font-medium text-primary">
                        основной
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground">
                    {FORMAT_HINTS[format]}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 rounded-xl bg-zinc-50 px-3 py-2.5 dark:bg-zinc-800/50">
        <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
          Так это выглядит
        </div>
        <div
          data-testid="volume-counters-preview"
          className="mt-1 text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-100"
        >
          {formatVolume(PREVIEW_VOLUME, formats)}
        </div>
      </div>

      <p className="mt-3 flex items-start gap-1.5 text-2xs leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 h-3 w-3 shrink-0" />
        Настройка общая для приложения: меняется и здесь, и кликом по счётчику в футере
        редактора.
      </p>
    </section>
  );
};
