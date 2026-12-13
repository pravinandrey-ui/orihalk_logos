import { describe, it, expect, beforeEach } from 'vitest';
import { useBookStore } from '../useBookStore';
import { getBookById } from '../../utils/storage';
import { stubWebStorage } from '../../test/helpers/storage';
import { ANALYSIS_PAYLOAD_FIELD_LIMIT } from '../../utils/chapterAnalysisPayload';

beforeEach(() => {
  stubWebStorage();
});

describe('useBookStore: analysisPayload главы', () => {
  it('сливает поля патча и пишет книгу в хранилище', () => {
    const book = useBookStore.getState().createNewBook('Замечания', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore.getState().setChapterAnalysisPayload(chapterId, {
      critic: '{"weaknesses":["Слабая сцена."]}',
      textUpdatedAt: 3,
    });
    useBookStore.getState().setChapterAnalysisPayload(chapterId, { beta: '1. Начало держит.' });

    const chapter = useBookStore.getState().currentBook!.chapters[0];
    expect(chapter.analysisPayload?.critic).toContain('Слабая сцена');
    expect(chapter.analysisPayload?.beta).toBe('1. Начало держит.');
    // Версия текста из первого патча не теряется при слиянии.
    expect(chapter.analysisPayload?.textUpdatedAt).toBe(3);
    expect(chapter.analysisPayload?.updatedAt).toBeGreaterThan(0);

    // Это часть документа книги, а не памяти сессии: сохранено в хранилище.
    const stored = getBookById(book.id)!.chapters[0];
    expect(stored.analysisPayload?.beta).toBe('1. Начало держит.');
  });

  it('свой analysis-агент получает отдельное поле и не затирает бету', () => {
    const book = useBookStore.getState().createNewBook('Свои', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore.getState().setChapterAnalysisPayload(chapterId, { beta: 'Отзыв беты.' });
    useBookStore.getState().setChapterAnalysisPayload(chapterId, {
      custom: { myChecker: 'Ответ своего агента.' },
    });

    const payload = useBookStore.getState().currentBook!.chapters[0].analysisPayload!;
    expect(payload.beta).toBe('Отзыв беты.');
    expect(payload.custom?.myChecker).toBe('Ответ своего агента.');
  });

  it('обрезает длинный ответ до лимита поля', () => {
    const book = useBookStore.getState().createNewBook('Лимит', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore.getState().setChapterAnalysisPayload(chapterId, {
      continuity: 'я'.repeat(ANALYSIS_PAYLOAD_FIELD_LIMIT + 1000),
    });

    const saved = useBookStore.getState().currentBook!.chapters[0].analysisPayload!.continuity!;
    expect(saved.length).toBeLessThanOrEqual(ANALYSIS_PAYLOAD_FIELD_LIMIT);
    expect(saved).toContain('ответ обрезан при сохранении');
  });

  it('неизвестная глава и пустой патч не переписывают книгу', () => {
    const book = useBookStore.getState().createNewBook('Без главы', 'Фэнтези', 'Идея');
    const before = useBookStore.getState().currentBook;

    useBookStore.getState().setChapterAnalysisPayload('нет-такой-главы', { beta: 'x' });
    useBookStore.getState().setChapterAnalysisPayload(book.chapters[0].id, {});

    expect(useBookStore.getState().currentBook).toBe(before);
  });
});
