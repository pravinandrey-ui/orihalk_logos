/**
 * Модель серии: первый класс, а не тег `seriesId`.
 *
 * `Series` собирается из книг с общим `Book.seriesId` (второго хранилища нет —
 * источники правды остаются книгами). Здесь — порядок томов, периоды, сквозные
 * линии (`PlotLine.scope: 'series'`), финал серии и контекст конкретного тома.
 */
import type { Book } from './book';
import { normalizeKey } from '../utils/strings';

/** Том серии: книга + порядок, период, арка и признак финала. */
export interface SeriesVolume {
  bookId: string;
  order: number;
  title: string;
  period?: string;
  isFinal: boolean;
}

/** Сквозная арка серии: имя и статус по всем томам. */
export interface SeriesArc {
  /** Стабильный id, если задан; иначе — нормализованное имя. */
  id: string;
  name: string;
  aliases: string[];
  status: string;
  /** В скольких томах встречается линия. */
  volumeCount: number;
}

/** Финал серии: финальный том и число сквозных линий, оставшихся открытыми. */
export interface SeriesFinale {
  finalVolumeId: string;
  openSeriesArcs: number;
}

export interface Series {
  id: string;
  title: string;
  volumes: SeriesVolume[];
  arcs: SeriesArc[];
  finale: SeriesFinale;
}

/** Позиция книги внутри серии: для предупреждений и финализатора. */
export interface SeriesContext {
  seriesId: string;
  position: number;
  total: number;
  isFinalVolume: boolean;
  previousTitle?: string;
  nextTitle?: string;
  nextPeriod?: string;
  openSeriesArcs: string[];
}

/** Сортировка томов: по `createdAt` (порядок создания = порядок чтения). */
function sortedSeriesBooks(books: Book[] | null | undefined, seriesId: string): Book[] {
  return (books ?? [])
    .filter(book => book.seriesId === seriesId)
    .slice()
    .sort((left, right) => left.createdAt - right.createdAt);
}

/** Внутренняя запись арки: кроме публичной сводки нужен последний том. */
interface ArcEntry {
  name: string;
  aliases: Set<string>;
  status: string;
  volumes: Set<string>;
  /** Индекс тома, где арка встречалась последний раз (для контекста и потерь). */
  lastIndex: number;
}

function isOpenArcStatus(status: string): boolean {
  return status === 'in_progress' || status === 'planned';
}

/**
 * Собрать арки по списку томов. Стабильный `seriesArcId` важнее имени: одна и
 * та же линия может называться по-разному в разных томах.
 */
function collectArcEntries(ordered: Book[]): Map<string, ArcEntry> {
  const arcMap = new Map<string, ArcEntry>();
  ordered.forEach((book, index) => {
    for (const line of book.entities?.plotLines ?? []) {
      if (line.scope !== 'series') continue;
      const id = line.seriesArcId?.trim() || normalizeKey(line.name);
      if (!id) continue;
      const entry = arcMap.get(id) ?? {
        name: line.name,
        aliases: new Set<string>(),
        status: line.status,
        volumes: new Set<string>(),
        lastIndex: index,
      };
      entry.volumes.add(book.id);
      entry.status = line.status;
      entry.lastIndex = index;
      if (line.name) {
        entry.name = line.name;
        entry.aliases.add(line.name);
      }
      for (const alias of line.aliases ?? []) entry.aliases.add(alias);
      arcMap.set(id, entry);
    }
  });
  return arcMap;
}

function seriesArcsFrom(arcMap: Map<string, ArcEntry>): SeriesArc[] {
  return [...arcMap.entries()].map(([id, entry]) => ({
    id,
    name: entry.name,
    aliases: [...entry.aliases],
    status: entry.status,
    volumeCount: entry.volumes.size,
  }));
}

/**
 * Открытые сквозные арки, у которых ещё есть события: арка должна встречаться
 * в текущем или будущем томе. Иначе это «потерянная» арка — её ловит
 * `seriesContinuity`, а не контекст тома.
 */
function openArcNamesForVolume(ordered: Book[], index: number): string[] {
  // Статус — на текущем томе, а «есть ли будущие события» — по всей серии:
  // арка может вернуться позже, и тогда она не потеряна.
  const history = collectArcEntries(ordered.slice(0, index + 1));
  const wholeSeries = collectArcEntries(ordered);
  return [...history.entries()]
    .filter(([id, entry]) => {
      if (!isOpenArcStatus(entry.status)) return false;
      const lastIndex = wholeSeries.get(id)?.lastIndex ?? entry.lastIndex;
      return lastIndex >= index;
    })
    .map(([, entry]) => entry.name);
}

/**
 * Собрать серию из книг. Ничего не пишет: это чтение общего канона.
 * Книги без `seriesId` в серию не входят.
 */
export function buildSeries(books: Book[] | null | undefined, seriesId: string): Series {
  const ordered = sortedSeriesBooks(books, seriesId);
  const volumes: SeriesVolume[] = ordered.map((book, index) => ({
    bookId: book.id,
    order: index + 1,
    title: book.title,
    ...(book.seriesPeriod ? { period: book.seriesPeriod } : {}),
    isFinal: index === ordered.length - 1,
  }));

  const arcs = seriesArcsFrom(collectArcEntries(ordered));

  const finalVolumeId = volumes[volumes.length - 1]?.bookId ?? '';
  return {
    id: seriesId,
    title: ordered[0]?.title ?? seriesId,
    volumes,
    arcs,
    finale: {
      finalVolumeId,
      openSeriesArcs: arcs.filter(arc => isOpenArcStatus(arc.status)).length,
    },
  };
}

/** Контекст тома: где он стоит в серии и какие сквозные арки открыты. */
export function seriesContextFor(
  books: Book[] | null | undefined,
  seriesId: string,
  bookId: string
): SeriesContext | null {
  const series = buildSeries(books, seriesId);
  if (series.volumes.length === 0) return null;
  const index = series.volumes.findIndex(volume => volume.bookId === bookId);
  if (index < 0) return null;
  const volume = series.volumes[index];
  const next = series.volumes[index + 1];
  const previous = series.volumes[index - 1];
  return {
    seriesId,
    position: index + 1,
    total: series.volumes.length,
    isFinalVolume: volume.isFinal,
    ...(previous ? { previousTitle: previous.title } : {}),
    ...(next ? { nextTitle: next.title, nextPeriod: next.period } : {}),
    // Контекст тома не подсматривает будущее: берём статус на текущем томе и
    // только те арки, у которых ещё есть события (текущий или будущие тома).
    openSeriesArcs: openArcNamesForVolume(sortedSeriesBooks(books, seriesId), index),
  };
}

/** Есть ли у книги продолжение в той же серии (нефинальный том). */
export function isNonFinalSeriesVolume(
  books: Book[] | null | undefined,
  seriesId: string,
  bookId: string
): boolean {
  const context = seriesContextFor(books, seriesId, bookId);
  return Boolean(context && !context.isFinalVolume);
}

/** Лёгкий контекст из метаданных: не читает документы книг. */
export interface SeriesMeta {
  id: string;
  title: string;
  createdAt: number;
  seriesId?: string;
}

/** Позиция тома по метаданным без чтения полных книг. */
export function seriesContextFromMeta(
  metas: SeriesMeta[] | null | undefined,
  seriesId: string,
  bookId: string
): SeriesContext | null {
  const ordered = (metas ?? [])
    .filter(meta => meta.seriesId === seriesId)
    .slice()
    .sort((left, right) => left.createdAt - right.createdAt);
  if (ordered.length === 0) return null;
  const index = ordered.findIndex(meta => meta.id === bookId);
  if (index < 0) return null;
  const next = ordered[index + 1];
  const previous = ordered[index - 1];
  return {
    seriesId,
    position: index + 1,
    total: ordered.length,
    isFinalVolume: index === ordered.length - 1,
    ...(previous ? { previousTitle: previous.title } : {}),
    ...(next ? { nextTitle: next.title } : {}),
    openSeriesArcs: [],
  };
}
