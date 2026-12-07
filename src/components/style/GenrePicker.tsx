import React, { useMemo, useState } from 'react';
import { Check, Info, LayoutGrid, Trash2, Wand2 } from 'lucide-react';
import { POPULAR_GENRES } from '../../data/genreCatalogue';
import { useGenreInfo } from '../../hooks/useGenreInfo';
import { Button } from '../ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import { chipClass } from '../ui/selection';
import { GenreInfoCard } from './GenreInfoCard';
import { GenrePickerDialog } from './GenrePickerDialog';

export interface GenrePickerProps {
  /** Текущий выбор жанровых ориентиров. */
  selectedGenres: string[];
  /** Переключить жанр (добавить/убрать). */
  onToggle: (genre: string) => void;
  /** Полный канонический список жанров (популярная полка + свои, без техник). */
  allGenres: string[];
  /**
   * Первая «полка» быстрого выбора. По умолчанию — встроенный список; Библиотека
   * может его переопределить (тумблер «Популярный» в разделе «Жанры»).
   */
  popularGenres?: string[];
  /** Разрешить добавление своего жанра (по умолчанию да). */
  allowCustomGenre?: boolean;
  /**
   * Точечное обогащение жанра через ИИ (иконка `Wand2` на чипе и в строках
   * диалога). Не передаётся в мастере импорта: там иконка была бы рекурсией.
   */
  onEnrich?: (genre: string) => void;
  className?: string;
}

/**
 * Жанровые ориентиры на экране: популярные чипы, выбранное и одна кнопка
 * «Выбрать», которая открывает **единственный** диалог жанров.
 *
 * Раньше здесь жили второй список («Показать все»), третий экран («Справочник
 * жанров») и поле «Свой жанр» — три входа в одно и то же содержимое с разными
 * кнопками. Теперь экран один (`GenrePickerDialog`), а чипы показывают выбор и
 * позволяют снять его без открытия окна.
 */
export const GenrePicker: React.FC<GenrePickerProps> = ({
  selectedGenres,
  onToggle,
  allGenres,
  popularGenres = POPULAR_GENRES,
  allowCustomGenre = true,
  onEnrich,
  className,
}) => {
  const genreInfo = useGenreInfo();
  const [dialogOpen, setDialogOpen] = useState(false);

  const extraSelected = useMemo(
    () => selectedGenres.filter(genre => !popularGenres.includes(genre)),
    [selectedGenres, popularGenres]
  );

  const renderChip = (genre: string) => {
    const isSelected = selectedGenres.includes(genre);
    const info = genreInfo(genre);
    return (
      <span
        key={genre}
        // Один язык выбора для всего приложения: жанр и контент-предупреждение
        // рядом должны выглядеть одинаково (`chipClass`).
        className={`${chipClass(isSelected)} py-1 pl-2.5 pr-1`}
      >
        <button
          type="button"
          onClick={() => onToggle(genre)}
          aria-pressed={isSelected}
          data-testid={`genre-chip-${genre}`}
          className="inline-flex items-center gap-1"
        >
          {isSelected && <Check className="h-3.5 w-3.5 text-primary" />}
          {genre}
        </button>
        {onEnrich && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={`Обогатить «${genre}» через ИИ`}
                data-testid={`genre-enrich-${genre}`}
                onClick={() => onEnrich(genre)}
                className={`flex h-4 w-4 items-center justify-center rounded-full transition-colors ${
                  isSelected
                    ? 'text-primary/70 hover:bg-primary/15 hover:text-primary'
                    : 'text-muted-foreground hover:bg-zinc-300/60 hover:text-zinc-700 dark:hover:bg-zinc-600'
                }`}
              >
                <Wand2 className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-xs">
              Обогатить через ИИ
            </TooltipContent>
          </Tooltip>
        )}
        {info && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                aria-hidden="true"
                className={`flex h-4 w-4 items-center justify-center rounded-full ${
                  isSelected ? 'text-primary/70' : 'text-muted-foreground'
                }`}
              >
                <Info className="h-3.5 w-3.5" />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs rounded-2xl border-zinc-200 p-3 dark:border-zinc-800">
              <GenreInfoCard entry={info} compact />
            </TooltipContent>
          </Tooltip>
        )}
      </span>
    );
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div className={`space-y-2 ${className || ''}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {popularGenres.map(renderChip)}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDialogOpen(true)}
            data-testid="genre-picker-open"
            className="h-7 gap-1 rounded-xl px-2.5 text-2xs"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-primary" />
            Выбрать
          </Button>

          <span className="text-2xs text-muted-foreground">
            Выбрано: {selectedGenres.length}
          </span>
        </div>

        {extraSelected.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/50">
            <span className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              Выбрано
            </span>
            {extraSelected.map(genre => (
              <button
                key={genre}
                type="button"
                onClick={() => onToggle(genre)}
                title={`Убрать «${genre}»`}
                data-testid={`genre-chip-${genre}`}
                className={`${chipClass(true)} px-2 py-0.5`}
              >
                {genre}
                <Trash2 className="h-2.5 w-2.5" />
              </button>
            ))}
          </div>
        )}

        <GenrePickerDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          selectedGenres={selectedGenres}
          onToggle={onToggle}
          allGenres={allGenres}
          popularGenres={popularGenres}
          allowCustomGenre={allowCustomGenre}
          onEnrich={onEnrich}
        />
      </div>
    </TooltipProvider>
  );
};
