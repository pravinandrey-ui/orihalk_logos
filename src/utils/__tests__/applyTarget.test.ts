import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import { resolveApplyChapter, resolveStageChapter } from '../applyTarget';

/**
 * Цель записи результата агента.
 *
 * Главное требование к резолверу — не «найти хоть что-нибудь»: подстановка
 * первой или активной главы и была тихой потерей текста. Поэтому «главы нет» —
 * это `null`, а не соседняя глава.
 */
describe('resolveApplyChapter', () => {
  const chapter = makeChapter({ number: 2, content: 'Текст второй главы.' });
  const book = makeBook({
    chapters: [makeChapter({ number: 1 }), chapter, makeChapter({ number: 3 })],
  });

  it('находит главу по id, даже если она не активная и не первая', () => {
    expect(resolveApplyChapter(book, chapter.id)?.number).toBe(2);
  });

  it('главы нет — `null`, без подстановки первой', () => {
    expect(resolveApplyChapter(book, 'chapter-missing')).toBeNull();
  });

  it('глава другой книги — тоже `null`', () => {
    const otherBook = makeBook();
    expect(resolveApplyChapter(otherBook, chapter.id)).toBeNull();
  });

  it('нет книги или id — `null`', () => {
    expect(resolveApplyChapter(null, chapter.id)).toBeNull();
    expect(resolveApplyChapter(book, '')).toBeNull();
  });
});

/**
 * Глава диалога внешнего этапа: номер прогона сильнее активной главы, иначе
 * ответ из чата уехал бы в ту главу, которую автор открыл после запуска.
 */
describe('resolveStageChapter', () => {
  const book = makeBook({
    chapters: [makeChapter({ number: 1 }), makeChapter({ number: 2 }), makeChapter({ number: 3 })],
  });
  const activeId = book.chapters[0].id;

  it('явный номер прогона важнее активной главы', () => {
    expect(resolveStageChapter(book, activeId, 3)?.number).toBe(3);
  });

  it('номера нет в книге — `null`, а не активная глава', () => {
    expect(resolveStageChapter(book, activeId, 99)).toBeNull();
  });

  it('без номера — активная глава, иначе первая', () => {
    expect(resolveStageChapter(book, book.chapters[1].id)?.number).toBe(2);
    expect(resolveStageChapter(book, 'chapter-missing')?.number).toBe(1);
  });
});
