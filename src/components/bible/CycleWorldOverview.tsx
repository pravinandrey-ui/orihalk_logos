import React, { useEffect, useMemo, useState } from 'react';
import type { Book } from '../../types/book';
import { useBookStore } from '../../stores/useBookStore';
import { readBookById } from '../../utils/storage';
import { buildSeriesOverview, type SeriesOverview } from '../../utils/seriesOverview';
import { countLabel } from '../../utils/pluralize';
import { formatGrouped } from '../../utils/volumeCounters';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { LIBRARY, INFO } from '../icons/semantics';

const KIND_LABELS: Record<string, string> = {
  characters: 'Персонажи',
  locations: 'Локации',
  items: 'Предметы',
  plotLines: 'Сюжетные линии',
};

/**
 * Обзор общего мира цикла: список томов, общие сущности и расхождения.
 * Полное редактирование/слияние — в «Обзоре цикла» (та же модалка, что с
 * карточки книги); здесь — спокойный обзор и вход туда.
 */
export const CycleWorldOverview: React.FC<{
  book: Book;
  onOpenSeries: () => void;
}> = ({ book, onOpenSeries }) => {
  const seriesId = book.seriesId ?? '';
  const bookList = useBookStore(state => state.bookList);
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const ids = bookList.filter(meta => meta.seriesId === seriesId).map(meta => meta.id);
    if (!ids.includes(book.id)) ids.push(book.id);
    setLoading(true);
    Promise.all(ids.map(id => readBookById(id)))
      .then(list => {
        if (cancelled) return;
        const loaded = list.filter((item): item is Book => Boolean(item));
        setBooks(loaded);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [book, bookList, seriesId]);

  const overview: SeriesOverview = useMemo(
    () => buildSeriesOverview(books.length > 0 ? books : [book], seriesId),
    [books, book, seriesId]
  );

  const groups: Record<string, typeof overview.bible.entities> = {};
  for (const entity of overview.bible.entities) {
    const list = groups[entity.kind] ?? [];
    list.push(entity);
    groups[entity.kind] = list;
  }

  return (
    <div className="space-y-4" data-testid="bible-cycle-overview">
      <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <LIBRARY className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-foreground">Общий мир цикла</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Здесь собраны тома цикла и сущности, которые встречаются в них. Полная правка
            общего канона и разрешение расхождений — в обзоре цикла.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenSeries}
          data-testid="bible-open-series"
          className="gap-1.5 rounded-xl text-xs"
        >
          Открыть обзор цикла…
        </Button>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-5 text-xs text-muted-foreground">
          Читаю книги цикла…
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="text-2xs uppercase tracking-wider text-muted-foreground">Тома</div>
              <div className="mt-1 text-lg font-bold text-foreground">{overview.volumes.length}</div>
              <div className="text-2xs text-muted-foreground">
                {countLabel(overview.totalChapters, ['глава', 'главы', 'глав'])} ·{' '}
                {formatGrouped(overview.totalWords)} слов
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="text-2xs uppercase tracking-wider text-muted-foreground">
                Общие сущности
              </div>
              <div className="mt-1 text-lg font-bold text-foreground">
                {overview.bible.entities.length}
              </div>
              <div className="text-2xs text-muted-foreground">
                встречаются в книгах цикла
              </div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="text-2xs uppercase tracking-wider text-muted-foreground">
                Расхождения
              </div>
              <div className="mt-1 text-lg font-bold text-foreground">
                {overview.bible.conflicts.length}
              </div>
              <div className="text-2xs text-muted-foreground">решает автор вручную</div>
            </div>
          </div>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h3 className="text-xs font-semibold text-foreground">Тома цикла</h3>
            <div className="mt-2 space-y-1.5">
              {overview.volumes.map(volume => (
                <div
                  key={volume.book.id}
                  data-testid={`cycle-volume-${volume.book.id}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-muted/40 px-3 py-2 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="font-semibold text-foreground">
                      {volume.book.title}
                    </span>
                    {volume.book.id === book.id && (
                      <Badge variant="accent" size="sm">
                        эта книга
                      </Badge>
                    )}
                    {volume.completed && (
                      <Badge variant="success" size="sm">
                        завершена
                      </Badge>
                    )}
                  </span>
                  <span className="text-2xs text-muted-foreground">
                    {volume.period ? `${volume.period} · ` : ''}
                    {countLabel(volume.chapters, ['глава', 'главы', 'глав'])} ·{' '}
                    {formatGrouped(volume.words)} слов
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h3 className="text-xs font-semibold text-foreground">Общие элементы мира</h3>
            {overview.bible.entities.length === 0 ? (
              <p className="mt-2 flex items-start gap-1.5 text-2xs text-muted-foreground">
                <INFO className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                В книгах цикла пока нет общих персонажей, локаций и предметов.
              </p>
            ) : (
              <div className="mt-2 space-y-3">
                {Object.entries(groups).map(([kind, entities]) => (
                  <div key={kind}>
                    <div className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {KIND_LABELS[kind] ?? kind}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {entities.map(entity => (
                        <Badge
                          key={`${entity.kind}-${entity.name}`}
                          variant="neutral"
                          size="sm"
                          title={`Встречается в книгах: ${entity.books.length}`}
                        >
                          {entity.name}
                          {entity.books.length > 1 ? ` · ${entity.books.length}` : ''}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {overview.bible.conflicts.length > 0 && (
              <div className="mt-3 rounded-xl border border-warning/30 bg-warning/10 p-3 text-2xs text-warning dark:border-warning/40">
                Расхождений: {overview.bible.conflicts.length}. Откройте обзор цикла, чтобы
                увидеть значения по книгам и выбрать верное.
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
