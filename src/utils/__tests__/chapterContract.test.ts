import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories/book';
import type { PlotLine } from '../../types/entities';
import {
  buildChapterContractBlock,
  deriveMustNotResolve,
  filterPrematureResolutions,
} from '../chapterContract';

const line = (overrides: Partial<PlotLine>): PlotLine => ({
  id: overrides.id ?? 'line-1',
  name: overrides.name ?? 'Линия',
  description: overrides.description ?? 'Описание',
  status: overrides.status ?? 'in_progress',
  ...overrides,
});

const sixteenChapterBook = () =>
  makeBook({
    chapters: Array.from({ length: 16 }, (_, index) =>
      makeChapter({ id: `ch-${index + 1}`, number: index + 1, content: 'Текст.' })
    ),
    entities: {
      characters: [],
      locations: [],
      items: [],
      plotLines: [
        line({ id: 'main', name: 'Главный конфликт', importance: 'main' }),
        line({ id: 'arc', name: 'Арка героя', importance: 'main' }),
        line({ id: 'side', name: 'Побочная линия', importance: 'minor' }),
      ],
    },
  });

describe('deriveMustNotResolve', () => {
  it('защищает основные линии до двух последних глав', () => {
    const book = sixteenChapterBook();
    expect(deriveMustNotResolve(book, 14)).toEqual(
      expect.arrayContaining(['Главный конфликт', 'Арка героя'])
    );
    expect(deriveMustNotResolve(book, 15)).not.toContain('Главный конфликт');
  });

  it('уважает план финала: линия, назначенная на 15, запрещена в 14', () => {
    const book = sixteenChapterBook();
    book.finaleConfig = {
      lastPlan: {
        mode: 'closed',
        completeness: 0,
        verdict: '',
        suggestions: [],
        threads: [],
        chapters: [
          { number: 15, title: 'Финал', plan: '', closes: ['Побочная линия'], kind: 'existing' },
        ],
        chapterCountDelta: 0,
      },
    };
    expect(deriveMustNotResolve(book, 14)).toContain('Побочная линия');
    expect(deriveMustNotResolve(book, 15)).not.toContain('Побочная линия');
  });
});

describe('filterPrematureResolutions', () => {
  it('убирает закрытие защищённой линии, но оставляет её развитие', () => {
    const book = sixteenChapterBook();
    const diff = {
      summaryOfEvents: '',
      emotionalScore: 0,
      charactersToCreate: [],
      charactersToUpdate: [],
      locationsToCreate: [],
      locationsToUpdate: [],
      itemsToCreate: [],
      itemsToUpdate: [],
      plotLinesToCreate: [],
      plotLinesToUpdate: [
        { name: 'Главный конфликт', status: 'resolved' as const, sourceQuote: 'цитата', canonFacts: [] },
        { name: 'Главный конфликт', status: 'in_progress' as const, sourceQuote: 'цитата', canonFacts: [] },
        { name: 'Побочная линия', status: 'resolved' as const, sourceQuote: 'цитата', canonFacts: [] },
      ],
    };
    const guard = filterPrematureResolutions(book, 14, diff);
    book.entities.plotLines.push(line({
      name: 'Судьба отца', aliases: ['Пропажа отца'], scope: 'series',
    }));
    const byAlias = {
      ...diff,
      plotLinesToUpdate: [{ ...diff.plotLinesToUpdate[0], name: 'Пропажа отца' }],
    };
    expect(filterPrematureResolutions(book, 16, byAlias, true).blocked).toEqual(['Пропажа отца']);
    expect(filterPrematureResolutions(book, 16, byAlias, false).blocked).toEqual([]);
    expect(guard.blocked).toEqual(['Главный конфликт']);
    expect(guard.diff.plotLinesToUpdate).toEqual([
      { name: 'Главный конфликт', status: 'in_progress', sourceQuote: 'цитата', canonFacts: [] },
      { name: 'Побочная линия', status: 'resolved', sourceQuote: 'цитата', canonFacts: [] },
    ]);
  });
});

describe('buildChapterContractBlock', () => {
  it('в последней главе тома разрешает локальный финал, а сквозной только в последнем томе', () => {
    const book = sixteenChapterBook();
    book.generationConfig = { targetChapterCount: 16, steps: ['world'], pauseBetweenChapters: false };
    book.entities.plotLines.push(line({ name: 'Исчезновение отца', scope: 'series' }));
    const middle = buildChapterContractBlock(book, 16, true);
    expect(middle).toContain('Разреши конфликт этого тома');
    expect(middle.split('Эта глава может закрыть:')[1]).not.toContain('Исчезновение отца');
    const final = buildChapterContractBlock(book, 16, false);
    expect(final).not.toContain('Глобальная развязка — не здесь');
    expect(final.split('Эта глава может закрыть:')[1]).toContain('Исчезновение отца');
  });
  it('называет запрещённые линии и требует локальный финал', () => {
    const block = buildChapterContractBlock(sixteenChapterBook(), 14);
    expect(block).toContain('КОНТРАКТ ГЛАВЫ 14');
    expect(block).toContain('«Главный конфликт»');
    expect(block).toContain('Не закрывай');
  });
});
