import React, { useMemo, useState } from 'react';
import { AVOID, CONFIRM, QUOTE, SEARCH, STYLE } from '../icons/semantics';
import type { AuthorStylePreset } from '../../data/schemas';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { cn } from '@/lib/utils';
import { SELECTED_SURFACE } from '../ui/selection';
import { StyleCreateMenu } from './StyleCreateMenu';
import { StyleOperatorTable, QuoteBadge } from './StyleOperatorTable';
import { buildMannerList, mannerBadge } from './mannerPickerModel';
import { syntheticProfileFromPreset } from '../../utils/catalogOverlay';
import type { MannerView } from './useMannerSelection';

export interface MannerPickerProps {
  /** Встроенные жанровые пресеты (только чтение). */
  genrePresets: AuthorStylePreset[];
  /** Свои пресеты из Библиотеки. */
  customPresets: AuthorStylePreset[];
  /** Жанры книги: парные пресеты идут сверху. */
  selectedGenres: string[];
  /** Текущая манера книги. */
  manner: MannerView | null;
  /** Применить манеру вместо текущей. */
  onApply: (preset: AuthorStylePreset) => void;
  /** Открыть диалог «Своя манера» (канал API/внешний чат). */
  onRequestCustomStyle: () => void;
  /** Пресет собран вручную (`StylePresetDialog`) — сразу применяем. */
  className?: string;
}

/**
 * Выбор манеры книги — **один** список, один порядок.
 *
 * Сверху пресеты, парные выбранным жанрам, затем остальные жанровые, затем свои.
 * Авторов и весов здесь больше нет: каталог удалён, манеру несёт только пресет.
 * Панель под списком показывает операторы, образец и антипаттерны — то же, что
 * уйдёт в промпт. «Своя манера» живёт в футере меню из двух пунктов: собрать
 * вручную или с моделью.
 */
export const MannerPicker: React.FC<MannerPickerProps> = ({
  genrePresets,
  customPresets,
  selectedGenres,
  manner,
  onApply,
  onRequestCustomStyle,
  className,
}) => {
  const [query, setQuery] = useState('');
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const model = useMemo(
    () =>
      buildMannerList({
        genrePresets,
        customPresets,
        selectedGenres,
        currentName: manner?.name ?? null,
        query,
      }),
    [genrePresets, customPresets, selectedGenres, manner?.name, query]
  );

  const focused = model.rows.find(row => row.preset.id === focusedId) ?? model.rows[0] ?? null;
  const detailProfile = focused ? syntheticProfileFromPreset(focused.preset) : null;

  return (
    <div className={cn('space-y-3', className)}>
      {/* Текущая манера: одна строка, без процентов и комбинаций. */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-zinc-50 px-3 py-2 dark:bg-zinc-800/40">
        <div className="min-w-0 text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200">
            <STYLE className="h-3.5 w-3.5 shrink-0 text-primary" />
            {manner ? (
              <span className="truncate" data-testid="manner-picker-current">
                Манера: «{manner.name}»
              </span>
            ) : (
              <span className="truncate" data-testid="manner-picker-current">
                Манера не выбрана
              </span>
            )}
          </span>
          <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
            {manner
              ? manner.profile?.style.tonality
              : 'Возьмём манеру жанра или соберём свою — одной манеры достаточно.'}
          </span>
        </div>
        <StyleCreateMenu compact label="Своя манера" onRequestCustomStyle={onRequestCustomStyle} onPresetCreated={onApply} />
      </div>

      <div className="relative">
        <SEARCH className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Поиск по названию, жанру, тональности…"
          aria-label="Поиск манеры"
          data-testid="manner-picker-search"
          className="h-8 rounded-xl pl-8 text-xs"
        />
      </div>

      <div
        role="listbox"
        aria-label="Манера книги"
        data-testid="manner-picker-list"
        className="max-h-[240px] space-y-1 overflow-y-auto scrollbar-soft"
      >
        {model.rows.length === 0 ? (
          <p className="rounded-xl bg-zinc-50 px-3 py-2 text-2xs text-muted-foreground dark:bg-zinc-800/40">
            Ничего не найдено — измените запрос или соберите свою манеру.
          </p>
        ) : (
          model.rows.map(row => {
            // Применённая манера и строка под фокусом — разные вещи: клик по
            // строке только показывает детали. `aria-selected` не должен
            // обещать применение, которого не было.
            const isFocused = row.preset.id === focused?.preset.id;
            return (
              <div
                key={row.preset.id}
                role="option"
                aria-selected={row.applied}
                data-testid={`manner-picker-row-${row.preset.id}`}
                className={cn(
                  'flex min-h-9 items-center gap-2 rounded-xl border px-2.5 py-1.5 transition-colors',
                  row.applied
                    ? cn(SELECTED_SURFACE, 'border-primary/30 dark:border-primary/40')
                    : isFocused
                      ? 'border-primary/20 bg-zinc-50 dark:border-primary/25 dark:bg-zinc-800/40'
                      : 'border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                )}
              >
                <button
                  type="button"
                  onClick={() => setFocusedId(row.preset.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        'truncate text-xs',
                        row.applied
                          ? 'font-semibold text-primary'
                          : 'font-semibold text-zinc-800 dark:text-zinc-200'
                      )}
                    >
                      {row.preset.name}
                    </span>
                    <Badge variant={row.applied ? 'accent' : 'muted'} size="sm">
                      {mannerBadge(row)}
                    </Badge>
                  </span>
                  <span className="block truncate text-2xs text-muted-foreground">{row.hint}</span>
                </button>

                <Button
                  size="sm"
                  variant={row.applied ? 'secondary' : 'outline'}
                  onClick={() => onApply(row.preset)}
                  aria-label={`Применить манеру «${row.preset.name}»`}
                  data-testid={`manner-picker-apply-${row.preset.id}`}
                  className="h-6 shrink-0 gap-1 rounded-lg px-2 text-2xs"
                >
                  {row.applied ? (
                    <>
                      <CONFIRM className="h-3 w-3" /> Применена
                    </>
                  ) : (
                    'Применить'
                  )}
                </Button>
              </div>
            );
          })
        )}
      </div>

      {detailProfile && (
        <div className="space-y-2.5 rounded-2xl border border-zinc-200/80 p-3 dark:border-zinc-800">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-semibold text-zinc-800 dark:text-zinc-100"
              data-testid="manner-picker-detail"
            >
              {detailProfile.name}
              {focused?.applied ? ' · применена' : ' · просмотр'}
            </span>
            {focused?.paired && <Badge variant="muted" size="sm">Манера жанра</Badge>}
          </div>
          <StyleOperatorTable profile={detailProfile} compact />
          {detailProfile.style.sampleQuote && (
            <div className="space-y-1 rounded-xl bg-zinc-50 p-2 dark:bg-zinc-800/40">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <QUOTE className="h-3.5 w-3.5" /> Образец
                </span>
                <QuoteBadge source={detailProfile.style.quoteSource ?? 'paraphrase'} />
              </div>
              <p className="max-h-28 overflow-y-auto whitespace-pre-wrap font-serif text-xs leading-relaxed text-zinc-600 scrollbar-soft dark:text-zinc-300">
                «{detailProfile.style.sampleQuote}»
              </p>
            </div>
          )}
          <div className="space-y-1 rounded-xl bg-zinc-50 p-2 dark:bg-zinc-800/40">
            <span className="flex items-center gap-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              <AVOID className="h-3.5 w-3.5" /> Избегать
            </span>
            <ul className="space-y-0.5">
              {detailProfile.style.antiPatterns.map(item => (
                <li key={item} className="text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
                  • {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
