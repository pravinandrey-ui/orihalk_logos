import { describe, expect, it } from 'vitest';
import { hasValidChapters, prepareBookFromJson } from '../bookJsonTransfer';
import { makeBook, makeChapter } from '../../test/factories/book';

/**
 * Импорт книги из JSON — единственный путь недоверенных данных. Верхнеуровневой
 * проверки `Array.isArray(chapters)` мало: `[null]` проходил её и падал уже при
 * сборке книги. Здесь фиксируем, что форма глав проверяется до записи.
 */
describe('prepareBookFromJson', () => {
  it('отвергает главы неверной формы', () => {
    const raw = JSON.parse(JSON.stringify(makeBook())) as { chapters: unknown[] };
    raw.chapters = [null];
    expect(prepareBookFromJson(JSON.stringify(raw), () => false)).toMatchObject({ ok: false });

    raw.chapters = [{ id: 'ch-1', title: 'Глава' }];
    expect(prepareBookFromJson(JSON.stringify(raw), () => false)).toMatchObject({ ok: false });
  });

  it('принимает корректную книгу и помечает копию при занятом id', () => {
    const book = makeBook({ chapters: [makeChapter({ content: 'Текст главы.' })] });
    const result = prepareBookFromJson(JSON.stringify(book), id => id === book.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.id).not.toBe(book.id);
    expect(result.book.title).toContain('(копия)');
    expect(result.book.chapters[0].content).toBe('Текст главы.');
  });
});

describe('hasValidChapters', () => {
  it('требует id, название, текст и номер у каждой главы', () => {
    expect(hasValidChapters([makeChapter()])).toBe(true);
    expect(hasValidChapters([])).toBe(true);
    expect(hasValidChapters([{ id: 'x', title: 't', content: 'c' }])).toBe(false);
    expect(hasValidChapters('nope')).toBe(false);
  });
});
