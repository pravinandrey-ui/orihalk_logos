/**
 * Ledger непрерывности: детерминированные факты «у кого что и где».
 *
 * Это не второй источник правды и не запись в книгу: ledger собирается на
 * чтении из Библии (`book.entities`) и главы-провенанса. Поэтому он не требует
 * `BOOK_SCHEMA_VERSION + 1` и не расходится с бэкапом.
 *
 * Знание («кто что знает») сюда пока не входит: в Библии нет структурного поля,
 * и угадывать его регулярками нельзя. Это следующий слой Q2.
 */
import type { Book } from '../../types/book';

export type LedgerFactKind =
  | 'possession'
  | 'location'
  | 'presence'
  | 'status'
  | 'knowledge'
  | 'plot-line';

export interface LedgerFact {
  id: string;
  kind: LedgerFactKind;
  /** Кто/что является субъектом факта. */
  subject: string;
  /** Владелец/локация/носитель — зависит от вида. */
  object?: string;
  /** Статус/значение для `status` и `plot-line`. */
  value?: string;
  chapterNumber?: number;
  /** Пока только Библия: текстовые цитаты — следующий слой. */
  source: 'entity';
  confidence: 'fact';
}

export type LedgerConflictKind =
  | 'inventory-mismatch'
  | 'location-mismatch'
  | 'missing-reference';

export interface LedgerConflict {
  id: string;
  kind: LedgerConflictKind;
  message: string;
  subject: string;
  chapterNumber?: number;
}

export interface ContinuityLedger {
  facts: LedgerFact[];
  conflicts: LedgerConflict[];
}

function factId(kind: LedgerFactKind, subject: string, object?: string, value?: string): string {
  return [kind, subject, object ?? '', value ?? ''].join('|');
}

function pushFact(facts: LedgerFact[], fact: Omit<LedgerFact, 'id' | 'source' | 'confidence'>) {
  const id = factId(fact.kind, fact.subject, fact.object, fact.value);
  if (facts.some(item => item.id === id)) return;
  facts.push({ ...fact, id, source: 'entity', confidence: 'fact' });
}

/** Собирает ledger и детерминированные конфликты из текущей Библии. */
export function buildContinuityLedger(book: Book | null | undefined): ContinuityLedger {
  if (!book) return { facts: [], conflicts: [] };
  const entities = book.entities;
  const facts: LedgerFact[] = [];
  const conflicts: LedgerConflict[] = [];

  const characterById = new Map(
    entities.characters.map(item => [item.id, item] as const)
  );
  const locationById = new Map(
    entities.locations.map(item => [item.id, item] as const)
  );
  const itemById = new Map(entities.items.map(item => [item.id, item] as const));

  const nameOfCharacter = (idOrName: string) =>
    characterById.get(idOrName)?.name ?? idOrName;
  const nameOfLocation = (idOrName: string) =>
    locationById.get(idOrName)?.name ?? idOrName;

  for (const item of entities.items) {
    pushFact(facts, {
      kind: 'status',
      subject: item.name,
      value: item.status,
      chapterNumber: item.lastUpdatedByChapter,
    });
    if (item.ownerId) {
      const owner = characterById.get(item.ownerId);
      if (owner) {
        pushFact(facts, {
          kind: 'possession',
          subject: item.name,
          object: owner.name,
          chapterNumber: item.lastUpdatedByChapter,
        });
      } else {
        conflicts.push({
          id: `missing-owner|${item.id}`,
          kind: 'missing-reference',
          subject: item.name,
          chapterNumber: item.lastUpdatedByChapter,
          message: `Предмет «${item.name}» ссылается на владельца, которого нет в Библии.`,
        });
      }
    }
    if (item.locationId) {
      const location = locationById.get(item.locationId);
      if (location) {
        pushFact(facts, {
          kind: 'location',
          subject: item.name,
          object: location.name,
          chapterNumber: item.lastUpdatedByChapter,
        });
      }
    }
  }

  for (const character of entities.characters) {
    pushFact(facts, {
      kind: 'status',
      subject: character.name,
      value: character.status,
      chapterNumber: character.lastUpdatedByChapter,
    });
    if (character.location) {
      pushFact(facts, {
        kind: 'location',
        subject: character.name,
        object: nameOfLocation(character.location),
        chapterNumber: character.lastUpdatedByChapter,
      });
    }
    for (const entry of character.inventory ?? []) {
      const item = itemById.get(entry) ?? entities.items.find(candidate => candidate.name === entry);
      pushFact(facts, {
        kind: 'possession',
        subject: item?.name ?? entry,
        object: character.name,
        chapterNumber: character.lastUpdatedByChapter,
      });
    }
    for (const fact of character.knowledge ?? []) {
      const value = fact.trim();
      if (!value) continue;
      pushFact(facts, {
        kind: 'knowledge',
        subject: character.name,
        value,
        chapterNumber: character.lastUpdatedByChapter,
      });
    }
  }

  for (const location of entities.locations) {
    pushFact(facts, {
      kind: 'status',
      subject: location.name,
      value: location.status,
      chapterNumber: location.lastUpdatedByChapter,
    });
    for (const inhabitant of location.currentInhabitants ?? []) {
      pushFact(facts, {
        kind: 'presence',
        subject: nameOfCharacter(inhabitant),
        object: location.name,
        chapterNumber: location.lastUpdatedByChapter,
      });
    }
  }

  for (const line of entities.plotLines) {
    pushFact(facts, {
      kind: 'plot-line',
      subject: line.name,
      value: line.status,
      chapterNumber: line.lastUpdatedByChapter,
    });
  }

  // Конфликт владения: предмет записан на A, но лежит в инвентаре B.
  for (const item of entities.items) {
    if (!item.ownerId) continue;
    const owner = characterById.get(item.ownerId);
    if (!owner) continue;
    for (const character of entities.characters) {
      if (character.id === owner.id) continue;
      const holds = (character.inventory ?? []).some(
        entry => entry === item.id || entry === item.name
      );
      if (!holds) continue;
      conflicts.push({
        id: `inventory|${item.id}|${character.id}`,
        kind: 'inventory-mismatch',
        subject: item.name,
        chapterNumber: item.lastUpdatedByChapter,
        message: `Предмет «${item.name}» записан на ${owner.name}, но лежит в инвентаре ${character.name}.`,
      });
    }
  }

  // Конфликт локации: герой в L, но другой L2 держит его в жителях.
  for (const character of entities.characters) {
    if (!character.location) continue;
    const current = locationById.get(character.location);
    if (!current) continue;
    for (const location of entities.locations) {
      if (location.id === current.id) continue;
      const present = (location.currentInhabitants ?? []).some(
        entry => entry === character.id || entry === character.name
      );
      if (!present) continue;
      conflicts.push({
        id: `location|${character.id}|${location.id}`,
        kind: 'location-mismatch',
        subject: character.name,
        chapterNumber: character.lastUpdatedByChapter,
        message: `«${character.name}» числится в «${current.name}», но также в жителях «${location.name}».`,
      });
    }
  }

  return { facts, conflicts };
}
