import { describe, expect, it } from 'vitest';
import {
  continuationTail,
  endsAtSentenceBoundary,
  mergeContinuation,
  proseBoundaryProblem,
} from '../runner/proseBoundary';

describe('proseBoundary', () => {
  it('узнаёт законченные фразы и реплики', () => {
    expect(endsAtSentenceBoundary('Он вошёл в комнату.')).toBe(true);
    expect(endsAtSentenceBoundary('— Вы опоздали!')).toBe(true);
    expect(endsAtSentenceBoundary('Она молчала…')).toBe(true);
    expect(endsAtSentenceBoundary('«Я не вернусь».')).toBe(true);
    expect(endsAtSentenceBoundary('— Я не вернусь».')).toBe(true);
  });

  it('не считает границей обрыв посреди слова, запятую и тире', () => {
    expect(endsAtSentenceBoundary('Или я активи')).toBe(false);
    expect(endsAtSentenceBoundary('Он сказал,')).toBe(false);
    expect(endsAtSentenceBoundary('— Я не')).toBe(false);
    expect(endsAtSentenceBoundary('')).toBe(false);
  });

  it('возвращает причину для статуса', () => {
    expect(proseBoundaryProblem('Готовая фраза.')).toBeNull();
    expect(proseBoundaryProblem('оборванный хвост')).toContain('оборван');
    expect(proseBoundaryProblem('   ')).toContain('пустой');
  });

  it('склеивает продолжение без дубля последней фразы', () => {
    const base = 'Он вошёл в комнату и закрыл дверь.';
    const continuation =
      'Он вошёл в комнату и закрыл дверь. На столе лежала папка.';
    expect(mergeContinuation(base, continuation)).toBe(
      'Он вошёл в комнату и закрыл дверь.\n\nНа столе лежала папка.'
    );
  });

  it('не портит текст при перекрытии с другими пробелами', () => {
    const base = 'Он вошёл в комнату и закрыл дверь.';
    const continuation = 'Он вошёл в комнату и закрыл  дверь. На столе лежала папка.';
    const merged = mergeContinuation(base, continuation);
    expect(merged).not.toContain('.\n\n. ');
    expect(merged).toContain('На столе лежала папка.');
  });

  it('не режет слово при склейке без перекрытия', () => {
    expect(mergeContinuation('Он начал', 'и закончил.')).toBe('Он начал\n\nи закончил.');
  });

  it('хвост для промпта не длиннее лимита и начинается с границы слова', () => {
    const text = `${'слово '.repeat(1000)}конец`;
    const tail = continuationTail(text, 100);
    expect(tail.length).toBeLessThanOrEqual(100);
    expect(tail.startsWith('слово') || tail.startsWith('сло')).toBe(true);
  });
});
