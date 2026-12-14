/**
 * SeriesBible: канон серии из книг с общим `Book.seriesId`.
 *
 * Слой только читает книги и сводит сущности по имени; он не пишет канон и не
 * заменяет Библию отдельной книги. Конфликты не усредняются: две разные версии
 * одного имени видны списком, решение принимает автор.
 */
import type { Book } from '../types/book';
import type { Character, Item, Location, PlotLine } from '../types/entities';
import { normalizeKey } from './strings';

export type SeriesEntityKind = 'characters' | 'locations' | 'items' | 'plotLines';

export interface SeriesEntityState {
  kind: SeriesEntityKind;
  name: string;
  /** Книги серии, где встречается имя (id). */
  books: string[];
  /** id сущности в каждой книге: правка серии идёт по этим адресам. */
  ids: Record<string, string>;
  descriptions: string[];
  statuses: string[];
  /** Голоса персонажей: у остальных видов пусто. */
  voices: string[];
  /** Последняя глава, где сущность обновлялась (максимум по книгам). */
  lastUpdatedByChapter?: number;
}

export interface SeriesBibleConflict {
  kind: SeriesEntityKind;
  name: string;
  field: 'description' | 'status' | 'voice';
  values: string[];
}

export interface SeriesBible {
  seriesId: string;
  books: Array<{ id: string; title: string; createdAt: number }>;
  entities: SeriesEntityState[];
  conflicts: SeriesBibleConflict[];
}

function entityOf(kind: SeriesEntityKind, book: Book): Array<Character | Location | Item | PlotLine> {
  return book.entities[kind];
}

export function buildSeriesBible(
  books: Book[] | null | undefined,
  seriesId: string
): SeriesBible {
  const series = (books ?? [])
    .filter(book => book.seriesId === seriesId)
    .slice()
    .sort((left, right) => left.createdAt - right.createdAt);
  const byKey = new Map<string, SeriesEntityState>();

  for (const book of series) {
    for (const kind of ['characters', 'locations', 'items', 'plotLines'] as SeriesEntityKind[]) {
      for (const entity of entityOf(kind, book)) {
        const name = entity.name.trim();
        if (!name) continue;
        const key = `${kind}\u0001${normalizeKey(name)}`;
        const state = byKey.get(key) ?? {
          kind,
          name,
          books: [],
          ids: {},
          descriptions: [],
          statuses: [],
          voices: [],
        };
        if (!state.books.includes(book.id)) state.books.push(book.id);
        state.ids[book.id] = entity.id;
        if ('voice' in entity) {
          const voice = (entity.voice || '').trim();
          if (voice && !state.voices.includes(voice)) state.voices.push(voice);
        }
        if (entity.description.trim() && !state.descriptions.includes(entity.description.trim())) {
          state.descriptions.push(entity.description.trim());
        }
        if (!state.statuses.includes(entity.status)) state.statuses.push(entity.status);
        if (
          entity.lastUpdatedByChapter !== undefined &&
          (state.lastUpdatedByChapter === undefined ||
            entity.lastUpdatedByChapter > state.lastUpdatedByChapter)
        ) {
          state.lastUpdatedByChapter = entity.lastUpdatedByChapter;
        }
        byKey.set(key, state);
      }
    }
  }

  const entities = [...byKey.values()];
  const conflicts: SeriesBibleConflict[] = [];
  for (const entity of entities) {
    if (entity.descriptions.length > 1) {
      conflicts.push({
        kind: entity.kind,
        name: entity.name,
        field: 'description',
        values: entity.descriptions,
      });
    }
    if (entity.statuses.length > 1) {
      conflicts.push({
        kind: entity.kind,
        name: entity.name,
        field: 'status',
        values: entity.statuses,
      });
    }
    if (entity.voices.length > 1) {
      conflicts.push({
        kind: entity.kind,
        name: entity.name,
        field: 'voice',
        values: entity.voices,
      });
    }
  }

  return {
    seriesId,
    books: series.map(book => ({
      id: book.id,
      title: book.title,
      createdAt: book.createdAt,
    })),
    entities,
    conflicts,
  };
}
