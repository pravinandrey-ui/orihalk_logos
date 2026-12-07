import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { cn } from '@/lib/utils';
import type { ChapterWordRange } from '../../types/book';
import {
  CHAPTER_VOLUME_PRESETS,
  CHAPTER_WORD_MAX,
  CHAPTER_WORD_MIN,
  ChapterWordRangeSchema,
  LONG_CHAPTER_WORD_THRESHOLD,
} from '../../utils/chapterVolume';

interface ChapterVolumeFieldsProps {
  value: ChapterWordRange;
  /** Вызывается только с валидным диапазоном (после клампа и проверки min < max). */
  onChange: (next: ChapterWordRange) => void;
  /** Компактный вариант для inline-редактора в рабочей зоне. */
  compact?: boolean;
}

/**
 * Поля «Объём главы»: два number-инпута, чипы-пресеты и предупреждение о лимитах.
 * Общий презентационный компонент для мастера настройки и рабочей зоны. Локальный
 * стейт позволяет печатать промежуточные значения; наружу уходит только валидный
 * диапазон (`ChapterWordRangeSchema`).
 */
export const ChapterVolumeFields: React.FC<ChapterVolumeFieldsProps> = ({
  value,
  onChange,
  compact,
}) => {
  const [min, setMin] = useState(String(value.min));
  const [max, setMax] = useState(String(value.max));

  useEffect(() => {
    setMin(String(value.min));
    setMax(String(value.max));
  }, [value.min, value.max]);

  const candidate = { min: parseInt(min, 10), max: parseInt(max, 10) };
  const valid = ChapterWordRangeSchema.safeParse(candidate).success;
  const longChapter = valid && candidate.max > LONG_CHAPTER_WORD_THRESHOLD;

  const commit = (nextMin: string, nextMax: string) => {
    const parsed = ChapterWordRangeSchema.safeParse({
      min: parseInt(nextMin, 10),
      max: parseInt(nextMax, 10),
    });
    if (parsed.success) onChange(parsed.data);
  };

  const activePresetId =
    CHAPTER_VOLUME_PRESETS.find(p => p.min === value.min && p.max === value.max)?.id ?? 'custom';

  const applyPreset = (presetMin: number, presetMax: number) => {
    setMin(String(presetMin));
    setMax(String(presetMax));
    onChange({ min: presetMin, max: presetMax });
  };

  const inputClass = cn('rounded-xl text-xs', compact ? 'h-8' : 'h-9');

  return (
    <div className="space-y-2.5">
      <div className={cn('grid gap-2', compact ? 'grid-cols-2' : 'grid-cols-2 sm:max-w-sm')}>
        <div className="space-y-1">
          <Label className="text-2xs font-medium text-muted-foreground dark:text-muted-foreground">
            Мин. слов
          </Label>
          <Input
            type="number"
            min={CHAPTER_WORD_MIN}
            max={CHAPTER_WORD_MAX}
            value={min}
            onChange={e => {
              setMin(e.target.value);
              commit(e.target.value, max);
            }}
            className={inputClass}
          />
        </div>
        <div className="space-y-1">
          <Label className="text-2xs font-medium text-muted-foreground dark:text-muted-foreground">
            Макс. слов
          </Label>
          <Input
            type="number"
            min={CHAPTER_WORD_MIN}
            max={CHAPTER_WORD_MAX}
            value={max}
            onChange={e => {
              setMax(e.target.value);
              commit(min, e.target.value);
            }}
            className={inputClass}
          />
        </div>
      </div>

      {!valid && (
        <p className="text-2xs leading-snug text-danger">
          Минимум — от {CHAPTER_WORD_MIN}, максимум — до {CHAPTER_WORD_MAX}, и минимум должен быть
          меньше максимума.
        </p>
      )}

      <div className="flex flex-wrap gap-1.5">
        {CHAPTER_VOLUME_PRESETS.map(preset => {
          const isActive = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.min, preset.max)}
              className={cn(
                'rounded-xl border px-2.5 py-1 text-2xs font-medium transition-colors',
                isActive
                  ? 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary'
                  : 'border-zinc-200 text-muted-foreground hover:border-primary/25 hover:text-zinc-700 dark:border-zinc-700 dark:text-muted-foreground dark:hover:text-zinc-200'
              )}
            >
              {preset.label}{' '}
              <span className="tabular-nums opacity-70">
                {preset.min}–{preset.max}
              </span>
            </button>
          );
        })}
        <span
          className={cn(
            'rounded-xl border px-2.5 py-1 text-2xs font-medium',
            activePresetId === 'custom'
              ? 'border-primary/25 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/15 dark:text-primary'
              : 'border-zinc-200 text-muted-foreground dark:border-zinc-700 dark:text-muted-foreground'
          )}
        >
          Своё
        </span>
      </div>

      {longChapter && (
        <div className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-snug text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
          <span>
            Длинные главы могут обрезаться лимитами провайдера — при необходимости поднимите «Макс.
            токенов» у Writer.
          </span>
        </div>
      )}
    </div>
  );
};
