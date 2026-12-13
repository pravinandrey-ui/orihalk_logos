import React from 'react';
import { BarChart3 } from 'lucide-react';
import type { Book } from '../../types/book';
import { TARGET_AUDIENCE_AGE_LABELS } from '../../types/book';
import { assessFinaleDistance, formatFinaleDistance } from '../../utils/finaleControl';
import { SectionHeader } from '../layout/SectionHeader';

/**
 * Шапка раздела: название книги и «паспорт» — короткие чипсы о том, в каких
 * условиях пишется текст.
 *
 * Шапка собрана тем же `SectionHeader`, что и в остальных четырёх разделах:
 * акцентный квадрат `bg-primary/10` с иконкой раздела, `h1` `text-xl font-bold`
 * и одна строка пояснения. Справа — чипсы: это слот действий шапки, а не второй
 * заголовок.
 *
 * Коридор объёма и «написано N из M глав» живут в карточке «Объём и баланс»:
 * здесь они дублировали её собственные факты, поэтому в шапке остаются только
 * жанр, аудитория и расстояние до финала.
 */
export const AnalyticsHeader: React.FC<{ book: Book }> = ({ book }) => {
  const distance = assessFinaleDistance(book);
  const genres = book.styleConfig?.selectedGenres ?? [];
  const audience = book.targetAudience?.age;

  const chips = [
    genres.length > 0 ? genres.join(' · ') : 'жанр не выбран',
    audience ? TARGET_AUDIENCE_AGE_LABELS[audience] : null,
    formatFinaleDistance(distance),
  ].filter((chip): chip is string => Boolean(chip));

  return (
    <SectionHeader
      icon={BarChart3}
      title={`Аналитика: «${book.title}»`}
      hint="Слой чтения: в каких условиях писался текст и почему глава удалась или просела"
      actions={
        <ul role="list" className="flex flex-wrap gap-1.5">
          {chips.map(chip => (
            <li
              key={chip}
              className="rounded-lg border border-zinc-200 px-2 py-1 text-2xs font-medium text-zinc-600 dark:border-zinc-800 dark:text-zinc-300"
            >
              {chip}
            </li>
          ))}
        </ul>
      }
    />
  );
};
