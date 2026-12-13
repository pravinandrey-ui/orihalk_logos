import { describe, expect, it } from 'vitest';
import type { ExtractedEntityDiff } from '../../types/agent';
import type { RejectedDiffRecord } from '../../types/revision';
import {
  applyQuoteRepairs,
  buildQuoteRepairPrompt,
  parseQuoteRepairs,
  shouldAutoRepairQuotes,
} from '../runner/quoteRepair';

const diff = (): ExtractedEntityDiff => ({
  summaryOfEvents: '',
  emotionalScore: 0,
  charactersToCreate: [],
  charactersToUpdate: [],
  locationsToCreate: [],
  locationsToUpdate: [],
  itemsToCreate: [],
  itemsToUpdate: [],
  plotLinesToCreate: [],
  plotLinesToUpdate: [],
});

const rejected: RejectedDiffRecord[] = [
  {
    category: 'charactersToUpdate',
    name: 'Марк',
    reason: 'quote-not-found',
    record: { name: 'Марк', status: 'active', canonFacts: [], sourceQuote: 'неточная цитата' },
  },
];

describe('quoteRepair', () => {
  it('строит промпт с текстом и id записи', () => {
    const prompt = buildQuoteRepairPrompt('Марк поправил очки.', rejected);
    expect(prompt).toContain('Марк поправил очки.');
    expect(prompt).toContain('#0');
    expect(prompt).toContain('Марк');
  });

  it('разбирает ремонт и подставляет цитату', () => {
    const repairs = parseQuoteRepairs('{"repairs":[{"id":0,"sourceQuote":"Марк поправил очки"}]}');
    expect(repairs).toEqual([{ id: 0, sourceQuote: 'Марк поправил очки' }]);
    const next = applyQuoteRepairs(diff(), rejected, repairs);
    expect(next.charactersToUpdate).toHaveLength(1);
    expect(next.charactersToUpdate[0].sourceQuote).toBe('Марк поправил очки');
  });

  it('авторемонт включается только для API-маршрута', () => {
    expect(shouldAutoRepairQuotes({ primary: { provider: 'local' } })).toBe(true);
    expect(shouldAutoRepairQuotes(null)).toBe(false);
  });
});
