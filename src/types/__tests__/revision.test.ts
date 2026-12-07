import { describe, it, expect } from 'vitest';
import { ExtractedEntityDiff } from '../agent';
import {
  buildRevisionSummary,
  filterEntityDiff,
  allDiffKeys,
  countDiffItems,
  diffItemKey,
  emptyRevisionBrief,
  isRevisionBriefEmpty,
  parseNumberedPoints,
} from '../revision';

function makeDiff(): ExtractedEntityDiff {
  return {
    summaryOfEvents: 'События',
    emotionalScore: 2,
    charactersToCreate: [
      {
        name: 'Аня',
        description: 'Новый персонаж',
        status: 'active',
        inventory: [],
        canonFacts: [],
        details: '',
        importance: 'minor',
        sourceQuote: '',
      },
      {
        name: 'Борис',
        description: 'Ещё один',
        status: 'active',
        inventory: [],
        canonFacts: [],
        details: '',
        importance: 'minor',
        sourceQuote: '',
      },
    ],
    charactersToUpdate: [
      {
        name: 'Виктор',
        status: 'deceased',
        addedInventory: [],
        removedInventory: [],
        canonFacts: [],
        sourceQuote: '',
      },
    ],
    locationsToCreate: [
      { name: 'Маяк', description: 'Башня', status: 'active', canonFacts: [], details: '', importance: 'minor', sourceQuote: '' },
    ],
    locationsToUpdate: [{ name: 'Порт', status: 'destroyed', canonFacts: [], sourceQuote: '' }],
    itemsToCreate: [
      { name: 'Компас', description: 'Артефакт', status: 'active', canonFacts: [], details: '', importance: 'minor', sourceQuote: '' },
    ],
    itemsToUpdate: [{ name: 'Клинок', status: 'lost', canonFacts: [], sourceQuote: '' }],
    plotLinesToCreate: [
      {
        name: 'Линия А',
        description: 'Суть',
        status: 'in_progress',
        involvedCharacters: [],
        canonFacts: [],
        details: '',
        importance: 'minor',
        sourceQuote: '',
      },
    ],
    plotLinesToUpdate: [{ name: 'Линия Б', status: 'resolved', canonFacts: [], sourceQuote: '' }],
  };
}

describe('buildRevisionSummary', () => {
  it('returns an empty string for an empty brief', () => {
    expect(buildRevisionSummary(emptyRevisionBrief())).toBe('');
    expect(isRevisionBriefEmpty(emptyRevisionBrief())).toBe(true);
  });

  it('includes only the sections that have selected items', () => {
    const summary = buildRevisionSummary({
      weaknesses: ['слабый темп'],
      suggestions: [],
      continuityIssues: ['мёртвый персонаж действует'],
      betaPoints: [],
      planGaps: [],
      styleNotes: [],
    });
    expect(summary).toContain('слабый темп');
    expect(summary).toContain('мёртвый персонаж действует');
    expect(summary).not.toContain('Практические советы');
    expect(summary).not.toContain('читательского восприятия');
  });

  /**
   * Авторские замечания в паспорт больше не попадают: их несёт блок
   * `[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]`, а паспорт объявляет иерархию словом.
   * Поле `styleNotes` осталось ради стабильности типа — в промпт оно не идёт.
   */
  it('паспорт не печатает авторских цитат и ссылается на блок замечаний', () => {
    const brief = {
      weaknesses: [],
      suggestions: [],
      continuityIssues: ['Мёртвый персонаж действует'],
      betaPoints: [],
      planGaps: [],
      styleNotes: ['Так плохо: «тьма сгущалась» — штамп'],
    };
    const summary = buildRevisionSummary(brief);

    expect(summary).toContain('Порядок приоритета');
    expect(summary).toContain('[ЗАМЕЧАНИЯ АВТОРА К ЭТОЙ ГЛАВЕ]');
    expect(summary).not.toContain('тьма сгущалась');
    // Секции `[1] Указания автора` больше нет: номер 1 в паспорте объявлен
    // преамбулой и живёт блоком, а не пунктами.
    expect(summary).not.toContain('[1] Указания автора');
    // Канон остаётся первым блоком паспорта: номер 1 объявлен преамбулой.
    expect(summary).toContain('[2] Противоречия канону');
    expect(isRevisionBriefEmpty(brief)).toBe(false);
  });

  it('держит жёсткий порядок блоков: канон → драматургия → бета', () => {
    const summary = buildRevisionSummary({
      planGaps: [],
      styleNotes: ['Убрать штамп в финале'],
      continuityIssues: ['Мёртвый персонаж действует'],
      weaknesses: ['Провисает темп'],
      suggestions: ['Сократить описание леса'],
      betaPoints: ['Хочется больше эмоций'],
    });

    const order = [
      '[2] Противоречия канону',
      '[3] Драматургия',
      '[4] Читательское восприятие',
    ].map(header => summary.indexOf(header));

    expect(order.every(index => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Правило минимальной правки живёт в преамбуле — оно часть инструкции.
    expect(summary).toContain('объём правки — минимальный');
  });

  it('при дедупе важнее канон: замечание непрерывности не съедается критиком', () => {
    const summary = buildRevisionSummary({
      weaknesses: ['Герой в двух местах одновременно'],
      suggestions: [],
      continuityIssues: ['герой в двух местах одновременно'],
      betaPoints: [],
      planGaps: [],
      styleNotes: [],
    });

    // Единственное вхождение — в блоке канона (приоритет выше драматургии), и
    // это именно цитата непрерывности: дедуп оставляет первое вхождение как есть,
    // поэтому в паспорте стоит строчная формулировка, а не вариант критика.
    expect(summary.split('герой в двух местах одновременно')).toHaveLength(2);
    expect(summary.indexOf('[2] Противоречия канону')).toBeLessThan(
      summary.indexOf('герой в двух местах одновременно')
    );
    expect(summary).not.toContain('[3] Драматургия');
  });

  it('lists every selected item as a bullet', () => {
    const summary = buildRevisionSummary({
      weaknesses: ['a', 'b'],
      suggestions: ['c'],
      continuityIssues: [],
      betaPoints: [],
      planGaps: [],
      styleNotes: [],
    });
    expect(summary).toContain('- a');
    expect(summary).toContain('- b');
    expect(summary).toContain('- c');
  });

  it('deduplicates items that repeat across sections', () => {
    const summary = buildRevisionSummary({
      weaknesses: ['Перегруженный диалог в финале'],
      suggestions: ['перегруженный диалог в финале'],
      continuityIssues: [],
      betaPoints: [],
      planGaps: [],
      styleNotes: [],
    });

    expect(summary).toContain('Перегруженный диалог в финале');
    // Советы повторяют слабое место — секция не создаётся.
    expect(summary).not.toContain('Практические советы');
  });

  it('deduplicates by normalized comparison, not exact match', () => {
    const summary = buildRevisionSummary({
      weaknesses: ['Провисает темп — в середине главы!'],
      suggestions: ['провисает темп в середине главы'],
      continuityIssues: [],
      betaPoints: [],
      planGaps: [],
      styleNotes: [],
    });

    const occurrences = summary.split('- ').length - 1;
    expect(occurrences).toBe(1);
  });
});

describe('parseNumberedPoints', () => {
  it('extracts numbered and bulleted list items', () => {
    const points = parseNumberedPoints(
      '1. Первое наблюдение длиной ок\n2) Второе наблюдение\n- Третье наблюдение'
    );
    expect(points).toEqual(['Первое наблюдение длиной ок', 'Второе наблюдение', 'Третье наблюдение']);
  });

  it('returns an empty array for unstructured prose', () => {
    expect(parseNumberedPoints('Просто абзац текста без списка.')).toEqual([]);
  });
});

describe('filterEntityDiff', () => {
  it('keeps only the selected items', () => {
    const diff = makeDiff();
    const selection = new Set([
      diffItemKey('charactersToCreate', 1), // Борис
      diffItemKey('locationsToUpdate', 0), // Порт
    ]);
    const filtered = filterEntityDiff(diff, selection);

    expect(filtered.charactersToCreate).toHaveLength(1);
    expect(filtered.charactersToCreate?.[0].name).toBe('Борис');
    expect(filtered.locationsToUpdate).toHaveLength(1);
    expect(filtered.charactersToUpdate).toHaveLength(0);
    expect(filtered.itemsToCreate).toHaveLength(0);
    // Нетронутые метаданные сохраняются
    expect(filtered.summaryOfEvents).toBe('События');
    expect(filtered.emotionalScore).toBe(2);
  });

  it('keeps арки closures even when nothing is selected', () => {
    const filtered = filterEntityDiff(makeDiff(), new Set());

    // Закрытие линии — единственная запись, которую нельзя снять галочкой.
    expect(countDiffItems(filtered)).toBe(1);
    expect(filtered.plotLinesToUpdate?.[0].name).toBe('Линия Б');
    expect(filtered.charactersToCreate).toHaveLength(0);
  });

  it('allDiffKeys не предлагает закрытия к выбору, но учитывает их в счётчике', () => {
    const diff = makeDiff();
    expect(countDiffItems(diff)).toBe(9);
    expect(allDiffKeys(diff)).toHaveLength(8);
    expect(allDiffKeys(diff)).not.toContain(diffItemKey('plotLinesToUpdate', 0));
  });

  it('обновление линии без закрытия остаётся выбираемым', () => {
    const diff = makeDiff();
    diff.plotLinesToUpdate = [{ name: 'Линия Б', status: 'in_progress', canonFacts: [], sourceQuote: '' }];
    expect(allDiffKeys(diff)).toContain(diffItemKey('plotLinesToUpdate', 0));
  });
});
