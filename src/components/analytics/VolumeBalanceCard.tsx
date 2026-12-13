import React from 'react';
import { Clock, Compass, FileText, Globe2, Hash, Layers, Users } from 'lucide-react';
import type { Book } from '../../types/book';
import { bookVolume, chapterVolume, formatVolume, formatGrouped } from '../../utils/volumeCounters';
import { countLabel, wordsLabel } from '../../utils/pluralize';
import { useVolumePrefsStore } from '../../stores/useVolumePrefsStore';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

/**
 * Объём и баланс глав — единственное место фактов рукописи: символы, средняя
 * глава, время чтения, сущности Библии, изменения мира и баланс глав.
 *
 * Числа, которые раньше дублировались в карточке расхода (символы, изменения
 * мира), живут здесь: расход отвечает только за токены.
 */
export const VolumeBalanceCard: React.FC<{
  book: Book;
  medianWords: number;
  range: { min: number; max: number };
}> = ({ book, medianWords, range }) => {
  const formats = useVolumePrefsStore(state => state.formats);
  const total = bookVolume(book.chapters);
  const chapters = book.chapters;
  const average = {
    words: chapters.length > 0 ? Math.round(total.words / chapters.length) : 0,
    chars: chapters.length > 0 ? Math.round(total.chars / chapters.length) : 0,
  };
  const readHours = (total.words / (200 * 60)).toFixed(1);
  const entityCount =
    book.entities.characters.length + book.entities.locations.length + book.entities.items.length;
  const worldChanges = chapters.reduce((sum, ch) => sum + (ch.entitiesChanged?.length || 0), 0);

  const withText = chapters.filter(ch => (ch.content || '').trim().length > 0);
  const longest = withText.reduce<Book['chapters'][number] | undefined>(
    (max, ch) => (!max || (ch.wordCount || 0) > (max.wordCount || 0) ? ch : max),
    undefined
  );
  const shortest = withText.reduce<Book['chapters'][number] | undefined>(
    (min, ch) => (!min || (ch.wordCount || 0) < (min.wordCount || 0) ? ch : min),
    undefined
  );
  const maxWords = Math.max(range.max, ...withText.map(ch => chapterVolume(ch).words), 1);

  return (
    <section
      data-testid="analytics-volume"
      className={cn(PANEL, 'space-y-4 p-5')}
      aria-labelledby="analytics-volume-title"
    >
      <h2 id="analytics-volume-title" className={CARD_TITLE}>
        Объём и баланс глав
      </h2>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <FileText className="h-4 w-4 text-muted-foreground" />
            Объём текста
          </div>
          <div className="mt-1 text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatVolume(total, formats)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <Layers className="h-4 w-4 text-muted-foreground" />
            Средняя глава
          </div>
          <div className="mt-1 text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatVolume(average, formats)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <Clock className="h-4 w-4 text-muted-foreground" />
            Время чтения
          </div>
          <div className="mt-1 text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            ~{readHours} ч. <span className="font-normal text-muted-foreground">при 200 сл./мин</span>
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <Hash className="h-4 w-4 text-muted-foreground" />
            Символов в рукописи
          </div>
          <div className="mt-1 text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatGrouped(total.chars)}
          </div>
          <p className={cn('mt-0.5', CARD_HINT)}>
            с пробелами, по всем {countLabel(chapters.length, ['глава', 'главы', 'глав'])}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <Globe2 className="h-4 w-4 text-muted-foreground" />
            Изменений мира
          </div>
          <div className="mt-1 text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatGrouped(worldChanges)}
          </div>
          <p className={cn('mt-0.5', CARD_HINT)}>зафиксировано агентами в Библии</p>
        </div>
        <div className="rounded-xl border border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <Users className="h-4 w-4 text-muted-foreground" />
            Сущности Библии
          </div>
          <div className="mt-1 text-xs font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
            {entityCount}
          </div>
          <p className={cn('mt-0.5', CARD_HINT)}>
            {countLabel(book.entities.characters.length, ['герой', 'героя', 'героев'])},{' '}
            {countLabel(book.entities.plotLines.length, ['линия', 'линии', 'линий'])}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            <Compass className="h-4 w-4 text-muted-foreground" /> Баланс глав
          </div>
          {longest && (
            <div className="flex items-baseline justify-between gap-2 rounded-lg bg-zinc-50 px-2.5 py-2 text-2xs dark:bg-zinc-800/60">
              <span className="truncate text-zinc-600 dark:text-zinc-300">Самая длинная</span>
              <span className="shrink-0 font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                {longest.title} · {formatVolume(chapterVolume(longest), formats)}
              </span>
            </div>
          )}
          {shortest && (
            <div className="flex items-baseline justify-between gap-2 rounded-lg bg-zinc-50 px-2.5 py-2 text-2xs dark:bg-zinc-800/60">
              <span className="truncate text-zinc-600 dark:text-zinc-300">Самая короткая</span>
              <span className="shrink-0 font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
                {shortest.title} · {formatVolume(chapterVolume(shortest), formats)}
              </span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-2 rounded-lg bg-zinc-50 px-2.5 py-2 text-2xs dark:bg-zinc-800/60">
            <span className="text-zinc-600 dark:text-zinc-300">Глав без текста</span>
            <span className="font-semibold text-warning dark:text-warning">
              {chapters.filter(ch => !(ch.content || '').trim()).length}
            </span>
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <span className="text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
              Коридор {range.min}–{range.max} сл. · медиана {formatGrouped(Math.round(medianWords))}
            </span>
          </div>
          <div className="relative h-24 overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-2 pb-2 dark:border-zinc-800 dark:bg-zinc-950/40">
            <div className="flex h-full items-end gap-1">
              {withText.map(ch => {
                const words = chapterVolume(ch).words;
                return (
                  <div
                    key={ch.id}
                    title={`${ch.title}: ${wordsLabel(words)}`}
                    className={cn(
                      'min-w-[6px] flex-1 rounded-t-sm',
                      words > range.max
                        ? 'bg-info'
                        : words < range.min
                          ? 'bg-warning'
                          : 'bg-primary'
                    )}
                    style={{ height: `${Math.max(4, (words / maxWords) * 100)}%` }}
                  />
                );
              })}
            </div>
          </div>
          <ul role="list" className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            <li className="text-2xs text-muted-foreground">
              <span className="mr-1 inline-block h-2 w-2 rounded-full bg-primary" />в коридоре
            </li>
            <li className="text-2xs text-muted-foreground">
              <span className="mr-1 inline-block h-2 w-2 rounded-full bg-warning" />ниже
            </li>
            <li className="text-2xs text-muted-foreground">
              <span className="mr-1 inline-block h-2 w-2 rounded-full bg-info" />выше
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
};
