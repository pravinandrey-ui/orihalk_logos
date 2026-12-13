import { describe, it, expect } from 'vitest';
import { assessFinaleApproach } from '../finaleControl';
import { makeBook, plotLine } from './finaleControlFixtures';

describe('assessFinaleApproach', () => {
  it('срабатывает после текста пред-финальной главы при открытых основных линиях', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 10,
      writtenChapters: 9,
      targetChapterCount: 10,
    });

    const approach = assessFinaleApproach(book, 9);
    expect(approach.shouldFinalize).toBe(true);
    expect(approach.openMainThreads).toBe(1);
    expect(approach.remainingPlanned).toBe(1);
    expect(approach.reason).not.toBe('');
  });

  it('не срабатывает, когда цель достигнута и финальная глава уже написана', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 10,
      writtenChapters: 10,
      targetChapterCount: 10,
    });

    const approach = assessFinaleApproach(book, 10);
    expect(approach.shouldFinalize).toBe(false);
    expect(approach.phase).toBeNull();
    expect(approach.reason).toBe('');
  });

  it('не срабатывает, пока текст главы не написан (регрессия: финализация «вместо» текста)', () => {
    // Написано 9 из 10 глав (пред-финальная — последняя с текстом), но главы 9
    // среди них нет: план без текста финализацию не запускает.
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 10,
      writtenChapters: 10,
      targetChapterCount: 10,
    });
    book.chapters[8].content = '';

    expect(assessFinaleApproach(book, 9).shouldFinalize).toBe(false);
    expect(assessFinaleApproach(book, 9).reason).toBe('');
  });

  it('не срабатывает раньше пред-финальной главы', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 4,
      writtenChapters: 4,
      targetChapterCount: 10,
    });
    expect(assessFinaleApproach(book, 4).shouldFinalize).toBe(false);
  });

  it('не срабатывает, когда все основные линии закрыты', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'resolved', 'main')],
      chapterCount: 10,
      writtenChapters: 9,
      targetChapterCount: 10,
    });
    const approach = assessFinaleApproach(book, 9);
    expect(approach.shouldFinalize).toBe(false);
    expect(approach.reason).toBe('');
  });

  it('на 70% книги даёт мягкую фазу и не останавливает прогон', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 8,
      writtenChapters: 8,
      targetChapterCount: 10,
    });

    const approach = assessFinaleApproach(book, 8);
    expect(approach.phase).toBe('early');
    expect(approach.early).toBe(true);
    expect(approach.shouldFinalize).toBe(false);
    expect(approach.reason).toBe('');
  });

  it('ранняя фаза молчит, когда план уже вшит', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 8,
      writtenChapters: 8,
      targetChapterCount: 10,
      finaleConfig: { earlyPlanDone: true },
    });
    expect(assessFinaleApproach(book, 8).phase).toBeNull();
  });

  it('ранняя фаза тоже требует текст главы (регрессия: план вместо текста)', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 8,
      writtenChapters: 8,
      targetChapterCount: 10,
    });
    book.chapters[7].content = '';
    expect(assessFinaleApproach(book, 8).phase).toBeNull();
  });

  it('порог ранней фазы настраивается книгой', () => {
    const book = makeBook({
      lines: [plotLine('Главный конфликт', 'in_progress', 'main')],
      chapterCount: 6,
      writtenChapters: 6,
      targetChapterCount: 10,
      finaleConfig: { earlyPlanRatio: 0.5 },
    });
    expect(assessFinaleApproach(book, 6).phase).toBe('early');
  });
});
