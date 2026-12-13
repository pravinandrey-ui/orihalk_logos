import { describe, it, expect } from 'vitest';
import {
  findParagraphMatches,
  paragraphMatches,
  paragraphSegments,
  searchLabel,
  stepMatch,
} from '../manuscriptImport/search';
import type { MarkupParagraph } from '../manuscriptImport/types';

const paragraphs: MarkupParagraph[] = [
  { text: 'Маяк светит.', heading: false },
  { text: 'Маяк гаснет, маяк молчит.', heading: false },
];

describe('findParagraphMatches', () => {
  it('находит совпадения по всем абзацам в порядке чтения', () => {
    const matches = findParagraphMatches(paragraphs, 'маяк');
    expect(matches.map(match => match.paragraph)).toEqual([0, 1, 1]);
    expect(matches.map(match => match.index)).toEqual([0, 1, 2]);
  });

  it('пустой запрос не даёт совпадений', () => {
    expect(findParagraphMatches(paragraphs, '   ')).toEqual([]);
  });
});

describe('paragraphMatches и paragraphSegments', () => {
  it('отбирает совпадения нужного абзаца', () => {
    const all = findParagraphMatches(paragraphs, 'маяк');
    expect(paragraphMatches(all, 0)).toHaveLength(1);
    expect(paragraphMatches(all, 1)).toHaveLength(2);
  });

  it('помечает кусочки абзаца глобальным номером совпадения', () => {
    const all = findParagraphMatches(paragraphs, 'маяк');
    const segments = paragraphSegments('Маяк гаснет, маяк молчит.', paragraphMatches(all, 1), 0);
    const highlighted = segments.filter(segment => segment.match);
    expect(highlighted.map(segment => segment.matchIndex)).toEqual([1, 2]);
  });
});

describe('searchLabel и stepMatch', () => {
  it('подпись счётчика и шаг по кругу', () => {
    const all = findParagraphMatches(paragraphs, 'маяк');
    expect(searchLabel(all, 0)).toBe('1 из 3');
    expect(stepMatch(all, 2, 1)).toBe(0);
    expect(stepMatch(all, 0, -1)).toBe(2);
    expect(stepMatch([], 0, 1)).toBe(-1);
  });
});
