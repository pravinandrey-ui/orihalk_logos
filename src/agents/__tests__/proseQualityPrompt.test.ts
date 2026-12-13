import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildCriticUserPrompt,
  buildReviserUserPrompt,
  buildWriterUserPrompt,
} from '../runner';
import { makeBook, makeChapter } from '../../test/factories';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

/** Текст с высокой плотностью сравнений и повторами — блок должен сработать. */
const HEAVY_PROSE = 'Она шла, как тень, и молчала, словно камень. '.repeat(24);

function bookWithHeavyFirstChapter() {
  return makeBook({
    chapters: [
      makeChapter({ number: 1, title: 'Глава 1', content: HEAVY_PROSE }),
      makeChapter({ number: 2, title: 'Глава 2', content: '' }),
    ],
  });
}

describe('качество прозы в промптах Q3', () => {
  it('писатель получает запрет повторять приёмы предыдущей главы', () => {
    const prompt = buildWriterUserPrompt(bookWithHeavyFirstChapter(), 2, 'План второй главы');
    expect(prompt).toContain('[НЕ ПОВТОРЯТЬ ИЗ ПРЕДЫДУЩЕЙ ГЛАВЫ]');
    expect(prompt).toContain('Сравнений было');
  });

  it('критик видит измеренные симптомы и просят подтвердить их полем', () => {
    const prompt = buildCriticUserPrompt(bookWithHeavyFirstChapter(), HEAVY_PROSE, 1);
    expect(prompt).toContain('[КАЧЕСТВО ПРОЗЫ');
    expect(prompt).toContain('proseFindings');
  });

  it('ревизор видит те же симптомы, но с запретом добавлять новые', () => {
    const prompt = buildReviserUserPrompt(
      HEAVY_PROSE,
      'Ослабить сравнения.',
      bookWithHeavyFirstChapter(),
      1
    );
    expect(prompt).toContain('[КАЧЕСТВО ПРОЗЫ');
    expect(prompt).toContain('Не добавляй новых сравнений');
  });

  it('чистый текст не добавляет блок в промпт', () => {
    const clean = 'Она вошла. Он поднял глаза.';
    const prompt = buildCriticUserPrompt(makeBook(), clean, 1);
    expect(prompt).not.toContain('[КАЧЕСТВО ПРОЗЫ');
    expect(prompt).not.toContain('proseFindings');
  });
});
