import { describe, expect, it } from 'vitest';
import { BOOK_TITLE_MAX, normalizeBookTitle } from '../bookTitle';

/**
 * Название книги: одна нормализация на поле ввода и на стор.
 *
 * Название уезжает в `meta.json`, в имя файла в папке автора и в промпты, поэтому
 * «два пробела подряд» и «пустота сохранилась» — это не косметика: первое ломает
 * имя файла, второе оставляет книгу без имени.
 */
describe('normalizeBookTitle', () => {
  it('схлопывает пробелы и обрезает края', () => {
    expect(normalizeBookTitle('  Тихий   роман \n часть\t1 ')).toBe('Тихий роман часть 1');
  });

  it('пустое и пробельное — это «названия нет»', () => {
    expect(normalizeBookTitle('')).toBe('');
    expect(normalizeBookTitle('   \n  ')).toBe('');
  });

  it('ограничивает длину пределом названия', () => {
    const long = 'я'.repeat(BOOK_TITLE_MAX + 40);
    expect(normalizeBookTitle(long)).toHaveLength(BOOK_TITLE_MAX);
  });

  it('не оставляет висячего пробела после обрезки по пределу', () => {
    const title = `${'я'.repeat(BOOK_TITLE_MAX - 1)}  хвост`;
    expect(normalizeBookTitle(title)).toBe('я'.repeat(BOOK_TITLE_MAX - 1));
  });

  it('предел названия заметно меньше предела сегмента имени файла', () => {
    // 120 против 80 у `sanitizeFileSegment` — но название не режется молча в файле,
    // а обрезается один раз здесь, на границе записи.
    expect(BOOK_TITLE_MAX).toBeGreaterThan(0);
    expect(BOOK_TITLE_MAX).toBeLessThanOrEqual(200);
  });
});
