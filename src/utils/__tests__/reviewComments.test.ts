import { describe, expect, it } from 'vitest';
import {
  anchorReviewComment,
  openReviewComments,
  rebaseReviewComment,
  rebaseReviewComments,
} from '../reviewComments';
import type { ReviewComment } from '../../types/reviewComment';

const CONTENT = 'Ирис вошла в архив. Свет дрожал на воде. Она нашла копию входа.';

function comment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: 'rc1',
    quote: 'Свет дрожал на воде.',
    start: CONTENT.indexOf('Свет дрожал на воде.'),
    end: CONTENT.indexOf('Свет дрожал на воде.') + 'Свет дрожал на воде.'.length,
    severity: 'P1',
    status: 'open',
    source: 'critic',
    text: 'Клише.',
    createdAt: 1,
    ...overrides,
  };
}

describe('якорные комментарии', () => {
  it('ставит комментарий на цитату', () => {
    const anchored = anchorReviewComment(CONTENT, { quote: 'копию входа', text: 'Нужна улика раньше.' });
    expect(anchored.start).toBe(CONTENT.indexOf('копию входа'));
    expect(anchored.end).toBe(anchored.start + 'копию входа'.length);
    expect(anchored.orphaned).toBe(false);
  });

  it('после вставки выше диапазон сдвигается, а не уезжает', () => {
    const shifted = 'Пролог. ' + CONTENT;
    const rebased = rebaseReviewComment(shifted, comment());
    expect(rebased.start).toBe(shifted.indexOf('Свет дрожал на воде.'));
    expect(rebased.orphaned).toBe(false);
  });

  it('исчезнувшая цитата помечается осиротевшей, но не удаляется', () => {
    const edited = CONTENT.replace('Свет дрожал на воде.', 'Свет стоял.');
    const rebased = rebaseReviewComment(edited, comment());
    expect(rebased.orphaned).toBe(true);
    expect(rebased.text).toBe('Клише.');
  });

  it('пересчитывает список и не теряет закрытые', () => {
    const list = rebaseReviewComments(CONTENT, [comment(), comment({ id: 'rc2', status: 'ignored' })]);
    expect(list.map(item => item.id)).toEqual(['rc1', 'rc2']);
    expect(openReviewComments(list).map(item => item.id)).toEqual(['rc1']);
  });

  it('пустая цитата сразу осиротевшая', () => {
    const anchored = anchorReviewComment(CONTENT, { quote: '   ', text: 'Без места.' });
    expect(anchored.orphaned).toBe(true);
  });

  it('повторяющаяся цитата получает разные якоря', () => {
    const text = 'Маяк мигнул. Ветер стих. Маяк мигнул снова.';
    const first = anchorReviewComment(text, { quote: 'Маяк мигнул', text: 'Первое.' });
    const second = anchorReviewComment(
      text,
      { quote: 'Маяк мигнул', text: 'Второе.' },
      Date.now(),
      first.end + 1
    );

    expect(first.start).toBe(0);
    expect(second.start).toBe(text.lastIndexOf('Маяк мигнул'));
    expect(second.start).not.toBe(first.start);
  });

  it('после правки комментарий возвращается к своему повтору, а не к первому', () => {
    const text = 'Маяк мигнул. Ветер стих. Маяк мигнул снова.';
    const quote = 'Маяк мигнул';
    const second = anchorReviewComment(
      text,
      { quote, text: 'Второе.' },
      Date.now(),
      text.indexOf(quote) + quote.length + 1
    );
    const edited = 'Вступление. ' + text;

    const rebased = rebaseReviewComment(edited, second);

    expect(rebased.start).toBe(edited.lastIndexOf(quote));
    expect(rebased.orphaned).toBe(false);
  });
});
