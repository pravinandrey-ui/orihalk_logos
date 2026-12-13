import { useId, useMemo, useState } from 'react';
import { BookMarked, Check, Info, Plus, Wand2, X } from 'lucide-react';
import { POPULAR_GENRES } from '../../data/genreCatalogue';
import { GENRE_GROUPS } from '../../data/genreAliases';
import { promptSetForGenres } from '../../data/genreSets';
import { PROMPT_SET_LABELS } from '../../agents/prompts/sets/types';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { useGenreInfo } from '../../hooks/useGenreInfo';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import { chipClass, selectableChipClass } from '../ui/selection';
import { cn } from '@/lib/utils';
import { CatalogBrowser } from '../pickers/CatalogBrowser';
import { CatalogDialog } from '../pickers/CatalogDialog';
import type { CatalogShelf } from '../pickers/types';
import { GenreInfoCard } from './GenreInfoCard';
import { STATUS_UNSET } from '../projects/wizard/wizardStatus';

/**
 * Единственный диалог выбора жанров на всё приложение.
 *
 * Раньше их было три: «Показать все» в `GenrePicker`, «Справочник жанров» и
 * диалог мастера — с одинаковым содержимым и разными кнопками. Автор спрашивал
 * «в чём отличие»; отличие было только в кнопках. Теперь один экран: поиск сверху,
 * полки «Популярные / Все по семействам», список, панель описания справа и подвал
 * с «Своим жанром», счётчиком и «Готово».
 *
 * Оболочка (`CatalogDialog` + `CatalogBrowser`) отвечает только за раскладку;
 * строка жанра, значок «есть готовый набор» и панель описания — здесь.
 */
export interface GenrePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedGenres: string[];
  onToggle: (genre: string) => void;
  allGenres: string[];
  popularGenres?: string[];
  /** Показывать ли поле «Свой жанр» в подвале (мастер импорта его не предлагает). */
  allowCustomGenre?: boolean;
  /** Точечное обогащение жанра через ИИ. */
  onEnrich?: (genre: string) => void;
}

/** Запись каталога жанров: id совпадает с каноническим именем жанра. */
interface GenreItem {
  id: string;
  label: string;
  hint?: string;
}

export function GenrePickerDialog({
  open,
  onOpenChange,
  selectedGenres,
  onToggle,
  allGenres,
  popularGenres = POPULAR_GENRES,
  allowCustomGenre = true,
  onEnrich,
}: GenrePickerDialogProps) {
  const genreInfo = useGenreInfo();
  const addCustomGenre = useLibraryStore(state => state.addCustomGenre);
  const [focusGenre, setFocusGenre] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState('');
  // У поля «Свой жанр» был только placeholder — доступного имени у него не было.
  const customGenreId = useId();

  const toItem = (genre: string): GenreItem => ({
    id: genre,
    label: genre,
    hint: genreInfo(genre)?.description,
  });

  const shelves = useMemo<CatalogShelf<GenreItem>[]>(
    () => [
      {
        id: 'popular',
        label: `Популярные (${popularGenres.length})`,
        items: popularGenres.map(toItem),
        testId: 'genre-dialog-tab-popular',
      },
      {
        id: 'families',
        label: `Все по семействам (${allGenres.length})`,
        items: allGenres.map(toItem),
        testId: 'genre-dialog-tab-families',
      },
    ],
    // `toItem` зависит только от справочника жанров.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [popularGenres, allGenres, genreInfo]
  );

  // Панель описания показывает запись из полного списка: полка «Популярные» —
  // подмножество, и выбранный жанр не должен терять описание при смене полки.
  const activeGenre = focusGenre && allGenres.includes(focusGenre) ? focusGenre : null;

  const submitCustomGenre = () => {
    const canonical = addCustomGenre(customValue);
    setCustomValue('');
    setCustomOpen(false);
    if (canonical && !selectedGenres.includes(canonical)) onToggle(canonical);
  };

  return (
    <TooltipProvider delayDuration={150}>
      <CatalogDialog
        open={open}
        onOpenChange={onOpenChange}
        testId="genre-picker-dialog"
        title="Жанры книги"
        description={
          <>
            Жанры задают ориентиры, стиль и набор промптов. Значок{' '}
            <Wand2 className="inline h-3 w-3 align-[-2px] text-primary" /> — у жанра есть готовый
            набор.
          </>
        }
        footer={
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {allowCustomGenre &&
                (customOpen ? (
                <>
                  <Label htmlFor={customGenreId} className="sr-only">
                    Свой жанр
                  </Label>
                  <Input
                    id={customGenreId}
                    autoFocus
                    value={customValue}
                    onChange={event => setCustomValue(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') submitCustomGenre();
                      if (event.key === 'Escape') {
                        setCustomOpen(false);
                        setCustomValue('');
                      }
                    }}
                    placeholder="Свой жанр — например «Ситком в космосе»"
                    className="h-8 max-w-[16rem] rounded-xl text-xs"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={submitCustomGenre}
                    className="h-8 rounded-xl text-2xs"
                  >
                    Добавить
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setCustomOpen(false);
                      setCustomValue('');
                    }}
                    aria-label="Отменить свой жанр"
                    className="h-8 w-8 rounded-xl text-muted-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setCustomOpen(true)}
                  className="inline-flex min-h-7 items-center gap-1 rounded-xl bg-zinc-50 px-2.5 py-1 text-2xs font-medium text-muted-foreground hover:text-primary dark:bg-zinc-800/40"
                >
                  <Plus className="h-3.5 w-3.5" /> Свой жанр
                </button>
              ))}
              <span className="text-2xs text-muted-foreground">
                Выбрано: {selectedGenres.length}
              </span>
            </div>
            <Button
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-xs"
              data-testid="genre-dialog-done"
            >
              <BookMarked className="h-3.5 w-3.5" /> Готово
            </Button>
          </>
        }
      >
        <CatalogBrowser<GenreItem>
          shelves={shelves}
          items={allGenres.map(toItem)}
          searchFields={item => [
            item.label,
            item.hint,
            ...(genreInfo(item.id)?.landmarks ?? []),
            ...(genreInfo(item.id)?.aliases ?? []),
          ]}
          searchPlaceholder="Поиск жанра — по имени, описанию или ориентиру…"
          searchTestId="genre-dialog-search"
          searchAriaLabel="Поиск жанра"
          groupOf={item => genreInfo(item.id)?.family}
          groupOrder={Object.keys(GENRE_GROUPS)}
          groupFallbackLabel="Свои жанры"
          focusId={activeGenre}
          onFocusChange={setFocusGenre}
          renderRow={(item, state) => {
            const isSelected = selectedGenres.includes(item.id);
            const info = genreInfo(item.id);
            const set = promptSetForGenres([item.id]);
            return (
              <div
                className={cn(
                  'flex min-h-7 items-center gap-1 rounded-xl border px-2 py-1 transition-colors',
                  selectableChipClass(isSelected),
                  state.focused && !isSelected && 'border-zinc-300 dark:border-zinc-700'
                )}
              >
                {/* Выбор жанра **только выбирает**: панель описания пиннится
                    кнопкой ⓘ (и наведением на широком экране). Раньше клик по
                    строке ставил фокус, на узком экране панель раскрывалась под
                    строкой — список прыгал под пальцем, а на десктопе описание
                    «залипало» на последнем отмеченном жанре. */}
                <button
                  type="button"
                  onClick={() => onToggle(item.id)}
                  aria-pressed={isSelected}
                  data-testid={`genre-dialog-item-${item.id}`}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-lg border',
                      isSelected
                        ? 'border-primary/30 bg-primary/15 text-primary'
                        : 'border-zinc-300 dark:border-zinc-600'
                    )}
                  >
                    {isSelected && <Check className="h-2.5 w-2.5" />}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        'block truncate text-xs',
                        isSelected ? 'font-semibold text-primary' : 'text-zinc-800 dark:text-zinc-200'
                      )}
                    >
                      {item.label}
                    </span>
                    {item.hint && (
                      <span className="block truncate text-2xs text-muted-foreground">
                        {item.hint}
                      </span>
                    )}
                  </span>
                </button>

                {set && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        data-testid={`genre-dialog-set-${item.id}`}
                        aria-label={`Есть готовый набор промптов: ${PROMPT_SET_LABELS[set]}`}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-primary/70"
                      >
                        <Wand2 className="h-3 w-3" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-xs">
                      Есть готовый набор: {PROMPT_SET_LABELS[set]}
                    </TooltipContent>
                  </Tooltip>
                )}

                {info && (
                  <button
                    type="button"
                    aria-label={`Что такое ${item.id}`}
                    onClick={state.onFocus}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-zinc-200 hover:text-zinc-700 dark:hover:bg-zinc-700"
                  >
                    <Info className="h-3 w-3" />
                  </button>
                )}

                {onEnrich && (
                  <button
                    type="button"
                    aria-label={`Обогатить «${item.id}» через ИИ`}
                    data-testid={`genre-browse-enrich-${item.id}`}
                    onClick={() => onEnrich(item.id)}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-zinc-200 hover:text-primary dark:hover:bg-zinc-700"
                  >
                    <Wand2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          }}
          renderDetail={item => {
            const info = genreInfo(item.id);
            if (!info) {
              return (
                <p className="text-xs leading-snug text-muted-foreground">
                  Описания пока нет — его можно добавить в Библиотеке.
                </p>
              );
            }
            const set = promptSetForGenres([item.id]);
            return (
              <div className="space-y-2">
                <div
                  data-testid="genre-dialog-info-name"
                  className="text-xs font-semibold text-zinc-800 dark:text-zinc-100"
                >
                  {item.id}
                </div>
                {set && (
                  <p className="rounded-lg bg-primary/10 px-2 py-1 text-2xs font-medium text-primary">
                    Набор: {PROMPT_SET_LABELS[set]}
                  </p>
                )}
                <GenreInfoCard entry={info} showName={false} showAliases />
              </div>
            );
          }}
          detailPlaceholder="Нажмите ⓘ у записи, чтобы прочитать описание, ориентиры и связанный набор промптов."
          detailTestId="genre-dialog-detail"
          emptyText="Жанры не найдены — измените запрос."
        />
      </CatalogDialog>
    </TooltipProvider>
  );
}

/** Компактные чипы выбранных жанров — то, что видно в плитке без диалога. */
export function GenreChips({
  genres,
  onToggle,
  emptyLabel = STATUS_UNSET,
}: {
  genres: string[];
  onToggle: (genre: string) => void;
  emptyLabel?: string;
}) {
  if (genres.length === 0) {
    return <span className="text-2xs text-muted-foreground">{emptyLabel}</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {genres.map(genre => (
        <button
          key={genre}
          type="button"
          onClick={() => onToggle(genre)}
          title={`Убрать «${genre}»`}
          data-testid={`genre-chip-${genre}`}
          className={`${chipClass(true)} px-2 py-0.5 text-2xs`}
        >
          {genre}
          <X className="h-2.5 w-2.5" />
        </button>
      ))}
    </div>
  );
}
