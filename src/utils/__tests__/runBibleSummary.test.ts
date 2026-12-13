import { describe, it, expect } from 'vitest';
import { ExtractedEntityDiffSchema } from '../../agents/schemas';
import { describeRunBible, summarizeRunEntities } from '../runBibleSummary';
import type { RunEntities } from '../../stores/useRunStore';

/**
 * Сводка по Библии — чтение журнала факта, а не второй путь записи. Тест держит
 * две вещи: нули не притворяются «изменений нет» (карточку не рисуем) и
 * подпись считает по правилам русского счёта, а не склеивает числа.
 */
function runWith(raw: Parameters<typeof ExtractedEntityDiffSchema.parse>[0]): RunEntities {
  return {
    diff: ExtractedEntityDiffSchema.parse(raw),
    chapters: [3],
    byChapter: {},
  };
}

describe('summarizeRunEntities', () => {
  it('прогон ещё не трогал Библию — карточки нет', () => {
    expect(summarizeRunEntities(null)).toBeNull();
  });

  it('пустой дифф — нули, но главы прогона сохраняются', () => {
    expect(summarizeRunEntities(runWith({}))).toEqual({
      charactersCreated: 0,
      charactersUpdated: 0,
      locations: 0,
      items: 0,
      plotLinesClosed: 0,
      plotLinesOpened: 0,
      updates: 0,
      chapters: 1,
      total: 0,
    });
  });

  it('считает создание, обновление и закрытые линии по категориям', () => {
    const summary = summarizeRunEntities(
      runWith({
        charactersToCreate: [{ name: 'Ирис' }, { name: 'Гарм' }],
        charactersToUpdate: [{ name: 'Ирис' }],
        locationsToCreate: [{ name: 'Порт' }],
        locationsToUpdate: [{ name: 'Порт' }],
        itemsToCreate: [{ name: 'Клинок' }],
        // Линия закрывается только `resolved`/`abandoned`: `progressNotes` без
        // статуса — движение линии, а не развязка.
        plotLinesToCreate: [{ name: 'Поиск' }, { name: 'Месть', status: 'planned' }],
        plotLinesToUpdate: [{ name: 'Тайна', status: 'resolved' }],
      })
    );

    expect(summary).toMatchObject({
      charactersCreated: 2,
      charactersUpdated: 1,
      locations: 2,
      items: 1,
      plotLinesClosed: 1,
      plotLinesOpened: 2,
      updates: 3,
      chapters: 1,
      total: 9,
    });
  });

  it('линия, созданная сразу закрытой, не считается открытой', () => {
    const summary = summarizeRunEntities(
      runWith({ plotLinesToCreate: [{ name: 'Крючок', status: 'abandoned' }] })
    );

    expect(summary?.plotLinesOpened).toBe(0);
    expect(summary?.plotLinesClosed).toBe(0);
    expect(summary?.total).toBe(1);
  });
});

describe('describeRunBible', () => {
  it('подпись перечисляет только ненулевые строки', () => {
    const summary = summarizeRunEntities(
      runWith({
        charactersToCreate: [{ name: 'Ирис' }, { name: 'Гарм' }],
        charactersToUpdate: [{ name: 'Ирис' }],
        locationsToUpdate: [{ name: 'Порт' }],
        plotLinesToCreate: [{ name: 'Поиск' }, { name: 'Месть' }],
        plotLinesToUpdate: [{ name: 'Тайна', status: 'resolved' }],
      })
    );
    expect(describeRunBible(summary!)).toBe(
      '+2 персонажа · 3 обновления · 1 линия закрыта · 2 линии открыты'
    );
  });

  it('без изменений пишет словами, а не нулями', () => {
    expect(describeRunBible(summarizeRunEntities(runWith({}))!)).toBe('Библия не менялась');
  });
});
