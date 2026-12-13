import React from 'react';
import { Compass, Layers } from 'lucide-react';
import type { GenreReferenceEntry } from '../../data/genreReference';
import { getGenreCraftProfile } from '../../data/genreCraft';
import { Badge } from '../ui/badge';
import { cn } from '@/lib/utils';

interface GenreInfoCardProps {
  entry: GenreReferenceEntry;
  /** Компактный режим (тултип, строка списка): описание без ориентиров. */
  compact?: boolean;
  /** Показывать поглощённые синонимы и поджанры. */
  showAliases?: boolean;
  /**
   * Печатать имя жанра. `false` — когда имя уже стоит в шапке панели: один факт
   * — одно место, иначе `Эпос` виден дважды подряд (панель «Жанры книги»).
   */
  showName?: boolean;
  className?: string;
}

/**
 * Карточка жанра: краткое описание, жанровые ориентиры, семейство и поглощённые
 * синонимы.
 *
 * Единый вид для тултипа «i» в `GenrePicker`, панели описания в
 * `GenrePickerDialog` и строки жанра в `LibraryGenresTab` — описания жанров не
 * дублируются.
 *
 * Бейджа «жанр каталога» и строки «Источник: справочник жанров / каталог
 * авторов» здесь больше нет: это была печать источника, а не состояния. Причина
 * пустого описания переехала в саму подсказку — «Описания пока нет — его можно
 * добавить в Библиотеке»: дальше ведёт «Обогатить», которое стоит и в строке, и
 * в панели Библиотеки.
 */
export const GenreInfoCard: React.FC<GenreInfoCardProps> = ({
  entry,
  compact = false,
  showAliases = false,
  showName = true,
  className,
}) => {
  const craft = getGenreCraftProfile(entry.name);
  return (
  <div className={className}>
    <div className="flex flex-wrap items-center gap-1.5">
      {showName && (
        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
          {entry.name}
        </span>
      )}
      <Badge variant="muted" size="sm" className="uppercase tracking-wide">
        {entry.family}
      </Badge>
    </div>

    <p
      className={cn(
        'mt-1.5 leading-relaxed text-zinc-600 dark:text-zinc-300',
        compact ? 'text-2xs' : 'text-xs'
      )}
    >
      {entry.description || 'Описания пока нет — его можно добавить в Библиотеке'}
    </p>

    {!compact && craft && (
      <div className="mt-2 space-y-1.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          Жанровый компас
        </div>
        <p className="text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
          <strong>Обещание:</strong> {craft.promise}
        </p>
        <div className="text-2xs leading-snug text-zinc-600 dark:text-zinc-300">
          <strong>Каркас:</strong> {craft.beats.slice(0, 3).join(' → ')}
        </div>
        <div className="text-2xs leading-snug text-warning dark:text-warning">
          <strong>Не делать:</strong> {craft.pitfalls.slice(0, 2).join('; ')}
        </div>
        <div className="text-2xs leading-snug text-muted-foreground">
          <strong>Опоры брифа:</strong> {craft.briefFocus.join(', ')}
        </div>
      </div>
    )}

    {!compact && entry.landmarks.length > 0 && (
      <div className="mt-2 space-y-1">
        <span className="flex items-center gap-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Compass className="h-3.5 w-3.5" /> Ориентиры
        </span>
        <ul className="space-y-0.5">
          {entry.landmarks.map(landmark => (
            <li
              key={landmark}
              className="text-2xs leading-snug text-zinc-600 dark:text-zinc-300"
            >
              • {landmark}
            </li>
          ))}
        </ul>
      </div>
    )}

    {showAliases && entry.aliases.length > 0 && (
      <div className="mt-2 space-y-1">
        <span className="flex items-center gap-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Layers className="h-3.5 w-3.5" /> Сведённые синонимы и поджанры
        </span>
        <div className="flex flex-wrap gap-1">
          {entry.aliases.map(alias => (
            <span
              key={alias}
              className="rounded-lg bg-zinc-100 px-1.5 py-0.5 text-2xs text-muted-foreground dark:bg-zinc-800 dark:text-muted-foreground"
            >
              {alias}
            </span>
          ))}
        </div>
      </div>
    )}
  </div>
  );
};
