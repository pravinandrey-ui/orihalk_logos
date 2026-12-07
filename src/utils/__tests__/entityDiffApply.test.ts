import { describe, it, expect } from 'vitest';
import { Character, Item, Location, PlotLine } from '../../types/entities';
import { applyItemUpdates, applyPlotLineUpdates } from '../entityDiffApply';

function line(overrides: Partial<PlotLine> = {}): PlotLine {
  return {
    id: 'plot-1',
    name: 'Главный конфликт',
    description: 'Герой ищет артефакт.',
    status: 'in_progress',
    importance: 'main',
    canonFacts: [],
    details: '',
    ...overrides,
  };
}

function update(overrides: Record<string, unknown> = {}) {
  return { name: 'Главный конфликт', sourceQuote: '', ...overrides } as never;
}

describe('applyPlotLineUpdates', () => {
  it('фиксирует закрытие: статус, глава, «как закрыта» и лор-запись', () => {
    const result = applyPlotLineUpdates(
      [line()],
      [
        update({
          status: 'resolved',
          resolutionSummary: 'Артефакт уничтожен, конфликт снят.',
          progressNotes: 'Герой уничтожает артефакт.',
        }),
      ],
      7,
      1000
    );

    const closed = result.plotLines[0];
    expect(closed.status).toBe('resolved');
    expect(closed.resolutionChapter).toBe(7);
    expect(closed.resolutionSummary).toBe('Артефакт уничтожен, конфликт снят.');
    expect(closed.details).toContain('[Гл. 7] Герой уничтожает артефакт.');
    expect(closed.lastUpdatedByChapter).toBe(7);

    expect(result.logs).toHaveLength(1);
    expect(result.logs[0]).toMatchObject({
      entityType: 'plotLines',
      entityName: 'Главный конфликт',
      action: 'status_changed',
      details: 'Артефакт уничтожен, конфликт снят.',
      timestamp: 1000,
    });
  });

  it('не двигает главу и формулировку закрытия при повторном диффе (идемпотентность)', () => {
    const closed = line({
      status: 'resolved',
      resolutionChapter: 3,
      resolutionSummary: 'Первая развязка.',
    });

    const result = applyPlotLineUpdates(
      [closed],
      [update({ status: 'resolved', resolutionSummary: 'Другая развязка.', progressNotes: 'Повтор.' })],
      9,
      2000
    );

    const same = result.plotLines[0];
    expect(same.resolutionChapter).toBe(3);
    expect(same.resolutionSummary).toBe('Первая развязка.');
    // Лор-заметка новой главы при этом дописывается: провенанс не теряется.
    expect(same.details).toContain('[Гл. 9] Повтор.');
  });

  it('не логирует пустое обновление и не трогает провенанс', () => {
    const updateRow = update({ status: 'in_progress' });
    const once = applyPlotLineUpdates([line()], [updateRow], 2, 1);
    expect(once.logs).toHaveLength(0);

    const second = applyPlotLineUpdates(once.plotLines, [updateRow], 2, 2);
    expect(second.logs).toHaveLength(0);
    expect(second.plotLines[0].lastUpdatedByChapter).toBeUndefined();
  });

  it('закрытие без описания оставляет поле пустым (аудит скажет «неизвестно как»)', () => {
    const result = applyPlotLineUpdates([line()], [update({ status: 'resolved' })], 4);
    expect(result.plotLines[0].resolutionChapter).toBe(4);
    expect(result.plotLines[0].resolutionSummary).toBeUndefined();
  });

  it('обрезает «как закрыта» по лимиту поля', () => {
    const long = 'слово '.repeat(100).trim();
    const result = applyPlotLineUpdates(
      [line()],
      [update({ status: 'resolved', resolutionSummary: long })],
      1
    );
    const summary = result.plotLines[0].resolutionSummary!;
    expect(summary.length).toBeLessThanOrEqual(301);
    expect(summary.endsWith('…')).toBe(true);
  });

  it('игнорирует неизвестную линию', () => {
    const result = applyPlotLineUpdates([line()], [update({ name: 'Нет такой', status: 'resolved' })], 1);
    expect(result.plotLines[0].status).toBe('in_progress');
    expect(result.logs).toHaveLength(0);
  });
});

function character(overrides: Partial<Character> = {}): Character {
  return {
    id: 'char-1',
    name: 'Виктор',
    description: 'Стражник.',
    status: 'active',
    inventory: [],
    ...overrides,
  };
}

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item-1',
    name: 'Компас',
    description: 'Медный компас.',
    status: 'active',
    ownerId: 'char-1',
    ...overrides,
  };
}

const location: Location = {
  id: 'loc-1',
  name: 'Маяк',
  description: 'Старый маяк.',
  status: 'active',
};

describe('applyItemUpdates', () => {
  it('передаёт предмет новому владельцу и держит инвентарь в согласии', () => {
    const owner = character({ id: 'char-2', name: 'Ирис' });
    // Имя предмета обязательно: дефолт `update()` — «Главный конфликт», это
    // строка сюжетной линии, и предмет по ней не находится.
    const result = applyItemUpdates([item()], [update({ name: 'Компас', newOwnerName: 'Ирис' })], {
      characters: [character(), owner],
      locations: [location],
      chapterNumber: 5,
      now: 100,
    });

    expect(result.items[0].ownerId).toBe('char-2');
    const viktor = result.characters.find(c => c.id === 'char-1')!;
    const iris = result.characters.find(c => c.id === 'char-2')!;
    // Старый владелец: в инвентаре могло лежать имя или id предмета — снимаем оба.
    expect(viktor.inventory).toEqual([]);
    expect(iris.inventory).toEqual(['Компас']);
    expect(result.logs[0].details).toContain('перешёл к Ирис');
  });

  it('ставит локацию и статус, логирует изменение статуса', () => {
    const result = applyItemUpdates(
      [item()],
      [update({ name: 'Компас', newLocationName: 'Маяк', status: 'lost' })],
      {
        characters: [character()],
        locations: [location],
        chapterNumber: 5,
      }
    );

    expect(result.items[0].locationId).toBe('loc-1');
    expect(result.items[0].status).toBe('lost');
    expect(result.logs[0].action).toBe('status_changed');
    expect(result.logs[0].details).toContain('статус: lost');
  });

  it('не трогает предмет без фактических изменений', () => {
    const result = applyItemUpdates([item()], [update({ name: 'Компас' })], {
      characters: [character()],
      locations: [location],
      chapterNumber: 5,
    });
    expect(result.logs).toHaveLength(0);
    expect(result.items[0]).toEqual(item());
  });
});
