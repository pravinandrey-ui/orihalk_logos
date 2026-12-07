import { describe, it, expect } from 'vitest';
import { resolveChapterToOpen } from '../chapterAdvance';
import { makeBook, makeChapter } from '../../test/factories/book';

/** Книга из трёх глав: 1 — с текстом, 2 и 3 — с планом без текста. */
function book() {
  return makeBook({
    chapters: [
      makeChapter({ id: 'ch1', number: 1, title: 'Глава 1', content: 'Готовый текст.' }),
      makeChapter({ id: 'ch2', number: 2, title: 'Глава 2', plan: 'План второй главы.' }),
      makeChapter({ id: 'ch3', number: 3, title: 'Глава 3', plan: 'План третьей главы.' }),
    ],
  });
}

describe('resolveChapterToOpen', () => {
  it('открывает спланированную главу впереди текущей', () => {
    expect(resolveChapterToOpen(book(), [2], 1)?.id).toBe('ch2');
  });

  it('не прыгает на главу, в которой уже стоит пользователь', () => {
    expect(resolveChapterToOpen(book(), [2], 2)).toBeNull();
  });

  it('из нескольких спланированных берёт первую без текста', () => {
    expect(resolveChapterToOpen(book(), [2, 3], 1)?.id).toBe('ch2');
  });

  it('пропускает главу, в которой уже есть текст', () => {
    const withText = makeBook({
      chapters: [
        makeChapter({ id: 'ch1', number: 1, content: 'Текст.' }),
        makeChapter({ id: 'ch2', number: 2, content: 'Тоже текст.' }),
        makeChapter({ id: 'ch3', number: 3 }),
      ],
    });
    expect(resolveChapterToOpen(withText, [2, 3], 1)?.id).toBe('ch3');
  });

  it('возвращает null, когда планов нет или книга пуста', () => {
    expect(resolveChapterToOpen(book(), [], 1)).toBeNull();
    expect(resolveChapterToOpen(null, [2], 1)).toBeNull();
  });
});
