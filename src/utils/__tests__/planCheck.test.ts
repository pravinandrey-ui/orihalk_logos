import { describe, expect, it } from 'vitest';
import { emptyEntities, makeBook } from '../../test/factories';
import { checkSceneAvailability } from '../continuity/planCheck';
import type { Character, Item } from '../../types/entities';

function character(overrides: Partial<Character> = {}): Character {
  return { id: 'a', name: 'Сомов', description: '', status: 'active', ...overrides };
}

function item(overrides: Partial<Item> = {}): Item {
  return { id: 'it-1', name: 'Копия входа', description: '', status: 'active', ...overrides };
}

function bookWith(entities: Partial<ReturnType<typeof emptyEntities>>) {
  return makeBook({ entities: { ...emptyEntities(), ...entities } });
}

describe('checkSceneAvailability', () => {
  it('молчит, если предмет у POV-героя', () => {
    const book = bookWith({
      characters: [character({ inventory: ['it-1'] })],
      items: [item({ ownerId: 'a' })],
    });
    expect(
      checkSceneAvailability(book, {
        scenePlan: { pov: 'Сомов', needs: 'Копия входа и печать' },
      })
    ).toEqual([]);
  });

  it('ловит предмет, записанный на другого героя', () => {
    const book = bookWith({
      characters: [character(), character({ id: 'b', name: 'Дорн' })],
      items: [item({ ownerId: 'b' })],
    });
    const issues = checkSceneAvailability(book, {
      scenePlan: { pov: 'Сомов', needs: 'достать «Копию входа»' },
    });
    expect(issues).toEqual([
      expect.objectContaining({ kind: 'item-not-held', itemName: 'Копия входа' }),
    ]);
  });

  it('ловит висячую ссылку владельца', () => {
    const book = bookWith({
      characters: [character()],
      items: [item({ ownerId: 'missing' })],
    });
    const issues = checkSceneAvailability(book, {
      scenePlan: { pov: 'Сомов', needs: 'Копия входа' },
    });
    expect(issues[0].kind).toBe('item-owner-missing');
  });

  it('без POV или needs молчит', () => {
    const book = bookWith({ characters: [character()], items: [item({ ownerId: 'b' })] });
    expect(checkSceneAvailability(book, { scenePlan: { needs: 'Копия входа' } })).toEqual([]);
    expect(checkSceneAvailability(book, { scenePlan: { pov: 'Сомов' } })).toEqual([]);
    expect(checkSceneAvailability(book, {})).toEqual([]);
  });

  it('не считает «письменный стол» письмом', () => {
    const book = bookWith({
      characters: [character(), character({ id: 'b', name: 'Король' })],
      items: [item({ id: 'it-letter', name: 'Письмо', ownerId: 'b' })],
    });
    expect(
      checkSceneAvailability(book, {
        scenePlan: { pov: 'Сомов', needs: 'письменный стол и печать' },
      })
    ).toEqual([]);
  });
});
