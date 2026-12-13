import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { CopyButton } from '../ui/copy-button';
import type { Book } from '../../types/book';
import { buildStyleInstruction, getStyleOperators } from '../../data/styleInstruction';
import { cn } from '@/lib/utils';
import { PANEL, CARD_TITLE, CARD_HINT } from './analyticsFormat';

/** Текст промпта собирает только `buildStyleInstruction` — второй копии нет. */
function styleInstruction(book: Book): string {
  const cfg = book.styleConfig;
  if (!cfg) return '';
  return buildStyleInstruction(
    (cfg.selectedAuthors ?? []).map(author => ({
      name: author.authorName,
      styleProfile: author.styleProfile,
    })),
    cfg.selectedGenres ?? [],
    cfg.customToneInstructions,
    cfg.userQuotes,
    book.targetAudience
  );
}

/**
 * Паспорт стиля: шесть операторов **манеры** книги, приёмы «избегать» и
 * collapsible-блок «как видит модель» (собранный промпт).
 *
 * Манер больше не бывает несколько, поэтому здесь нет ни ведущего автора, ни
 * долей влияния: связь «книга → манера» держится на одной записи со снимком
 * профиля. Живые авторы в паспорте не называются — только название манеры.
 */
export const StylePassportCard: React.FC<{ book: Book }> = ({ book }) => {
  const [open, setOpen] = useState(false);
  // Ссылка на массив привязана к книге: без мемоизации `?? []` давал бы новый
  // массив на каждый рендер, и `useMemo` ниже пересобирался бы вхолостую.
  const authors = useMemo(() => book.styleConfig?.selectedAuthors ?? [], [book]);
  const genres = book.styleConfig?.selectedGenres ?? [];

  const manner = useMemo(() => authors.find(author => author.styleProfile) ?? null, [authors]);
  const operators = manner?.styleProfile ? getStyleOperators(manner.styleProfile) : [];
  const antiPatterns = manner?.styleProfile?.style.antiPatterns ?? [];
  const instruction = useMemo(() => styleInstruction(book), [book]);

  if (authors.length === 0 && genres.length === 0 && !instruction) {
    return (
      <section
        data-testid="analytics-style-passport"
        className={cn(PANEL, 'p-5')}
        aria-labelledby="analytics-style-title"
      >
        <h2 id="analytics-style-title" className={CARD_TITLE}>
          Паспорт стиля
        </h2>
        <p className={cn('mt-1', CARD_HINT)}>
          Стиль не задан: модель пишет своим голосом. Выберите жанры и манеру — условия письма
          станут видимыми здесь.
        </p>
      </section>
    );
  }

  return (
    <section
      data-testid="analytics-style-passport"
      className={cn(PANEL, 'space-y-3 p-5')}
      aria-labelledby="analytics-style-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="analytics-style-title" className={CARD_TITLE}>
          Паспорт стиля
        </h2>
        {manner && (
          <span className={CARD_HINT} data-testid="analytics-style-manner">
            Манера: «{manner.authorName}»
          </span>
        )}
      </div>

      {genres.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {genres.map(genre => (
            <span
              key={genre}
              className="rounded-lg bg-primary/10 px-2 py-0.5 text-2xs font-semibold text-primary dark:bg-primary/15 dark:text-primary"
            >
              {genre}
            </span>
          ))}
        </div>
      )}

      {operators.length > 0 ? (
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {operators.map(operator => (
            <div
              key={operator.label}
              className="rounded-xl border border-zinc-200/80 px-3 py-2 dark:border-zinc-800"
            >
              <dt className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground dark:text-muted-foreground">
                {operator.label}
              </dt>
              <dd className="mt-0.5 text-xs leading-snug text-zinc-800 dark:text-zinc-200">
                {operator.value || '—'}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className={CARD_HINT}>
          Манера не выбрана: показываем только жанровое руководство и собранный промпт.
        </p>
      )}

      {antiPatterns.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-2xs font-semibold text-muted-foreground dark:text-muted-foreground">
            Избегать:
          </span>
          {antiPatterns.map(pattern => (
            <span
              key={pattern}
              className="rounded-lg border border-warning/30 px-2 py-0.5 text-2xs text-warning dark:border-warning/40 dark:text-warning"
            >
              {pattern}
            </span>
          ))}
        </div>
      )}

      {instruction && (
        <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setOpen(value => !value)}
              className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-600 dark:text-zinc-300"
              aria-expanded={open}
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Как видит модель
            </button>
            <CopyButton
              text={instruction}
              iconOnly
              variant="ghost"
              ariaLabel="Скопировать собранный промпт стиля"
              className="text-muted-foreground hover:text-primary"
            />
          </div>
          {open && (
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap border-t border-zinc-200 px-3 py-2 font-mono text-2xs leading-relaxed text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
              {instruction}
            </pre>
          )}
        </div>
      )}
    </section>
  );
};
