import { describe, expect, it } from 'vitest';
import { makeBook, emptyEntities } from '../../test/factories';
import { buildContinuityLedger } from '../continuity/ledger';
import type { Character, Item, Location, PlotLine } from '../../types/entities';

function character(overrides: Partial<Character> = {}): Character {
  return {
    id: 'ch-a',
    name: 'Сомов',
    description: '',
    status: 'active',
    ...overrides,
  };
}

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'it-1',
    name: 'Копия входа',
    description: '',
    status: 'active',
    ...overrides,
  };
}

function location(overrides: Partial<Location> = {}): Location {
  return {
    id: 'loc-1',
    name: 'Архив',
    description: '',
    status: 'active',
    ...overrides,
  };
}

function plotLine(overrides: Partial<PlotLine> = {}): PlotLine {
  return {
    id: 'pl-1',
    name: 'Копия входа',
    description: '',
    status: 'in_progress',
    ...overrides,
  };
}

describe('buildContinuityLedger', () => {
  it('строит владение, локации и линии из Библии', () => {
    const book = makeBook({
      entities: {
        ...emptyEntities(),
        characters: [character({ inventory: ['it-1'], location: 'loc-1', knowledge: ['Печать поддельная'] })],
        items: [item({ ownerId: 'ch-a', locationId: 'loc-1' })],
        locations: [location({ currentInhabitants: ['ch-a'] })],
        plotLines: [plotLine()],
      },
    });
    const ledger = buildContinuityLedger(book);

    expect(ledger.facts.some(fact => fact.kind === 'possession' && fact.subject === 'Копия входа')).toBe(true);
    expect(ledger.facts.some(fact => fact.kind === 'location' && fact.subject === 'Сомов')).toBe(true);
    expect(ledger.facts.some(fact => fact.kind === 'presence' && fact.subject === 'Сомов')).toBe(true);
    expect(
      ledger.facts.some(
        fact => fact.kind === 'knowledge' && fact.value === 'Печать поддельная'
      )
    ).toBe(true);
    expect(ledger.facts.some(fact => fact.kind === 'plot-line' && fact.subject === 'Копия входа')).toBe(true);
    expect(ledger.conflicts).toEqual([]);
  });

  it('ловит предмет в чужом инвентаре', () => {
    const book = makeBook({
      entities: {
        ...emptyEntities(),
        characters: [character(), character({ id: 'ch-b', name: 'Дорн', inventory: ['it-1'] })],
        items: [item({ ownerId: 'ch-a' })],
        locations: [],
        plotLines: [],
      },
    });
    const ledger = buildContinuityLedger(book);
    expect(ledger.conflicts).toEqual([
      expect.objectContaining({ kind: 'inventory-mismatch', subject: 'Копия входа' }),
    ]);
  });

  it('ловит героя в двух локациях и висячую ссылку владельца', () => {
    const book = makeBook({
      entities: {
        ...emptyEntities(),
        characters: [character({ location: 'loc-1' })],
        items: [item({ ownerId: 'missing' })],
        locations: [
          location({ currentInhabitants: [] }),
          location({ id: 'loc-2', name: 'Порт', currentInhabitants: ['ch-a'] }),
        ],
        plotLines: [],
      },
    });
    const ledger = buildContinuityLedger(book);
    expect(ledger.conflicts.map(conflict => conflict.kind).sort()).toEqual([
      'location-mismatch',
      'missing-reference',
    ]);
  });

  it('не мутирует книгу и пустую книгу переносит', () => {
    const book = makeBook({ entities: emptyEntities() });
    const before = JSON.stringify(book);
    buildContinuityLedger(book);
    expect(JSON.stringify(book)).toBe(before);
    expect(buildContinuityLedger(null)).toEqual({ facts: [], conflicts: [] });
  });
});
