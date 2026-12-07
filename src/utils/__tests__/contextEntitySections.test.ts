import { describe, it, expect } from 'vitest';
import {
  INDEX_CHAR_BUDGET,
  buildEntitySections,
  buildIndexSection,
} from '../contextEntitySections';
import type { CompactEntityRef } from '../entityRelevance';
import type { EntitiesState, PlotLine } from '../../types/entities';

/** Пачка имён индекса: длина имени и статуса одинаковая, варьируется только N. */
function manyCharacters(count: number, status = 'active'): CompactEntityRef[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `c${i}`,
    name: `Персонаж-${String(i + 1).padStart(2, '0')}`,
    status,
  }));
}

function entities(overrides: Partial<EntitiesState> = {}): EntitiesState {
  return { characters: [], locations: [], items: [], plotLines: [], ...overrides };
}

describe('Библия в промпте: место предмета и обитатели локации', () => {
  it('показывает, где лежит предмет без владельца', () => {
    const world = entities({
      locations: [{ id: 'l1', name: 'Порт Кальвейн', status: 'active', description: 'порт' }],
      items: [
        { id: 'i1', name: 'Компас', status: 'active', locationId: 'l1', description: 'медный' },
      ],
    });

    expect(buildEntitySections(world, 400).itemsSection).toContain('Находится: Порт Кальвейн');
  });

  it('не выводит место, если локация книги не найдена', () => {
    const world = entities({
      items: [{ id: 'i1', name: 'Компас', status: 'active', locationId: 'нет-такой', description: '' }],
    });

    expect(buildEntitySections(world, 400).itemsSection).not.toContain('Находится');
  });

  it('выводит обитателей локации по именам персонажей', () => {
    const world = entities({
      characters: [
        { id: 'c1', name: 'Ирис', status: 'active', description: 'героиня' },
        { id: 'c2', name: 'Виктор', status: 'deceased', description: 'антигерой' },
      ],
      locations: [
        { id: 'l1', name: 'Порт Кальвейн', status: 'active', description: 'порт', currentInhabitants: ['c1'] },
      ],
    });

    const section = buildEntitySections(world, 400).locationsSection;

    expect(section).toContain('Обитатели: Ирис');
    // В списке обитателей только Ирис — имя второго персонажа не подставляется.
    expect(section).not.toContain('Виктор');
  });
});

describe('капы справочных секций контекста', () => {
  it('индекс прочих сущностей ограничен бюджетом в символах и считает остаток', () => {
    // Кап в штуках не ограничивал объём: индекс рос линейно от размера мира.
    // Теперь потолок — символьный, и он не зависит от длины имён.
    const characters = manyCharacters(60);

    const section = buildIndexSection({ characters, locations: [], items: [], plotLines: [] });

    expect(section.length).toBeLessThanOrEqual(INDEX_CHAR_BUDGET);
    expect(section).toContain('Персонаж-01');
    expect(section).toContain('…и ещё');
  });

  it('растущий мир не раздувает индекс: 400 сущностей всё равно влезают в бюджет', () => {
    const section = buildIndexSection(
      {
        characters: manyCharacters(100),
        locations: manyCharacters(100),
        items: manyCharacters(100),
        plotLines: manyCharacters(100),
      },
      { budgetChars: INDEX_CHAR_BUDGET }
    );

    expect(section.length).toBeLessThanOrEqual(INDEX_CHAR_BUDGET);
  });

  it('при тесном бюджете персонажи вытесняют предметы: у видов есть приоритет', () => {
    const budgetChars = 140;
    const item = [{ id: 'i1', name: 'Компас', status: 'active' }];

    const withCharacters = buildIndexSection(
      { characters: manyCharacters(30), locations: [], items: item, plotLines: [] },
      { budgetChars }
    );
    expect(withCharacters).toContain('Персонажи:');
    expect(withCharacters).not.toContain('Компас');
    expect(withCharacters.length).toBeLessThanOrEqual(budgetChars);

    // Тот же предмет в одиночестве места получает — значит дело в приоритете,
    // а не в том, что предметы «не умеют» попадать в индекс.
    const itemsOnly = buildIndexSection(
      { characters: [], locations: [], items: item, plotLines: [] },
      { budgetChars }
    );
    expect(itemsOnly).toContain('Компас');
  });

  it('неактивные персонажи уходят в одну сводку, а не отдельными строками', () => {
    const section = buildIndexSection({
      characters: [
        { id: 'c1', name: 'Иван', status: 'deceased' },
        { id: 'c2', name: 'Пётр', status: 'lost' },
      ],
      locations: [],
      items: [],
      plotLines: [],
    });

    expect(section).toContain('Неактивные: Иван (погиб), Пётр (пропал)');
    expect(section).not.toContain('Персонажи:');
  });

  it('счётчик «…и ещё N» сохраняется, даже если ни одно имя не влезло', () => {
    const section = buildIndexSection(
      { characters: manyCharacters(5), locations: [], items: [], plotLines: [] },
      { budgetChars: 60 }
    );

    expect(section).toBe('[ПРОЧИЕ СУЩНОСТИ МИРА (индекс)]\nПерсонажи: …и ещё 5');
  });

  it('закрытые линии приходят в секцию из всей книги, а не только из кадра', () => {
    // В `focused` режиме релевантных закрытых линий может не быть вовсе, но
    // запрет «не переигрывай развязку» обязан остаться в промпте.
    const closed: PlotLine = {
      id: 'p-closed',
      name: 'Тайна маяка',
      status: 'resolved',
      description: 'тайна',
      resolutionChapter: 2,
      resolutionSummary: 'Смотритель оказался братом.',
    };

    const section = buildEntitySections(entities({ plotLines: [] }), 400, [closed])
      .closedPlotLinesSection;

    expect(section).toContain('Тайна маяка');
    expect(section).toContain('как закрыта: Смотритель оказался братом.');
  });

  it('закрытые линии ограничены свежими развязками', () => {
    const plotLines: PlotLine[] = Array.from({ length: 10 }, (_, i) => ({
      id: `p${i}`,
      name: `Линия-${String(i + 1).padStart(2, '0')}`,
      status: 'resolved' as const,
      description: '',
      resolutionChapter: i + 1,
      resolutionSummary: 'развязка',
    }));

    const section = buildEntitySections(entities({ plotLines }), 400).closedPlotLinesSection;

    expect(section).toContain('глава закрытия: 10');
    expect(section).not.toContain('Линия-01');
    expect(section).toContain('…и ещё 2 закрытых линий');
  });
});
