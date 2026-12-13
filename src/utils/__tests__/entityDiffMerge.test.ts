import { describe, expect, it } from 'vitest';
import type { ExtractedEntityDiff } from '../../types/agent';
import { emptyEntities } from '../../test/factories';
import { mergeEntities } from '../entityDiffMerge';

/**
 * Слияние диффа «Хранителя мира» с Библией. Два дефекта, найденных ревью:
 * повторное «создать» плодило дубли по имени, а `locationName` предмета
 * игнорировался (связь с локацией терялась).
 */
describe('mergeEntities', () => {
  it('не создаёт второй персонаж с тем же именем в области', () => {
    const entities = emptyEntities();
    entities.characters.push({
      id: 'char-1',
      name: 'Ивар',
      description: 'Старый смотритель',
      status: 'active',
      canonFacts: [],
    });

    const diff = {
      charactersToCreate: [{ name: 'Ивар', description: 'Новый смотритель' }],
    } as ExtractedEntityDiff;
    const { entities: next, logs } = mergeEntities(entities, diff, { chapterNumber: 2 });

    expect(next.characters).toHaveLength(1);
    expect(next.characters[0].description).toBe('Старый смотритель');
    expect(logs).toHaveLength(0);
  });

  it('разрешает locationName предмета в locationId', () => {
    const entities = emptyEntities();
    entities.locations.push({
      id: 'loc-1',
      name: 'Маяк',
      description: 'Каменный маяк на скале.',
      status: 'active',
      canonFacts: [],
    });

    const diff = {
      itemsToCreate: [{ name: 'Ключ', description: 'Латунный ключ.', locationName: 'Маяк' }],
    } as ExtractedEntityDiff;
    const { entities: next } = mergeEntities(entities, diff, { chapterNumber: 1 });

    expect(next.items).toHaveLength(1);
    expect(next.items[0].locationId).toBe('loc-1');
  });

  it('не создаёт дубль локации и сюжетной линии', () => {
    const entities = emptyEntities();
    entities.locations.push({
      id: 'loc-1',
      name: 'Маяк',
      description: 'Каменный маяк.',
      status: 'active',
      canonFacts: [],
    });
    entities.plotLines.push({
      id: 'plot-1',
      name: 'Пропавший смотритель',
      description: 'Смотритель исчез.',
      status: 'in_progress',
      canonFacts: [],
    });

    const diff = {
      locationsToCreate: [{ name: 'Маяк', description: 'Ещё один.' }],
      plotLinesToCreate: [{ name: 'Пропавший смотритель', description: 'Снова.' }],
    } as ExtractedEntityDiff;
    const { entities: next } = mergeEntities(entities, diff, { chapterNumber: 3 });

    expect(next.locations).toHaveLength(1);
    expect(next.plotLines).toHaveLength(1);
  });
});
