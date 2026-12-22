import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import {
  mergeSceneWithNextInBook,
  setScenePovInBook,
  splitChapterAtSelectionInBook,
  startSceneBeforeSelectionInBook,
} from '../chapterStructure';
import { contentRevision, sceneCount } from '../chapterScenes';
import { getRelevantContext } from '../contextBuilder';

function chapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: 'ch-1',
    number: 1,
    title: 'Глава 1',
    plan: '',
    content: 'Первая сцена.\n\n* * *\n\nВторая сцена.',
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
    ...overrides,
  };
}

function book(chapters: Chapter[] = [chapter()]): Book {
  return {
    id: 'book-1',
    title: 'Книга',
    genre: 'Проза',
    synopsis: '',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters,
    createdAt: 0,
    updatedAt: 0,
  } as Book;
}

describe('chapterStructure', () => {
  it('начинает сцену перед выделением и добавляет слот POV', () => {
    const base = book([chapter({ scenePovs: ['Анна', ''], content: 'Анна вошла. Потом села.' })]);
    const updated = startSceneBeforeSelectionInBook(base, 'ch-1', 'Потом села.');
    expect(updated).not.toBeNull();
    const ch = updated!.chapters[0];
    expect(sceneCount(ch.content)).toBe(2);
    expect(ch.scenePovs?.length).toBe(2);
  });

  it('объединяет сцену со следующей и сохраняет оба текста', () => {
    const updated = mergeSceneWithNextInBook(
      book([chapter({ scenePovs: ['Анна', 'Борис'] })]),
      'ch-1',
      0
    );
    expect(updated).not.toBeNull();
    const ch = updated!.chapters[0];
    expect(sceneCount(ch.content)).toBe(1);
    expect(ch.content).toContain('Первая сцена.');
    expect(ch.content).toContain('Вторая сцена.');
    expect(ch.scenePovs?.[0]).toBe('Анна');
  });

  it('меняет POV сцены и умеет вернуть наследование', () => {
    const withPov = setScenePovInBook(book(), 'ch-1', 1, 'Борис');
    expect(withPov!.chapters[0].scenePovs?.[1]).toBe('Борис');
    const cleared = setScenePovInBook(withPov!, 'ch-1', 1, null);
    expect(cleared!.chapters[0].scenePovs).toBeUndefined();
  });

  it('делит главу на две без потери текста и переносит комментарий второй части', () => {
    const base = book([
      chapter({
        content: 'Первая часть. Вторая часть.',
        reviewComments: [
          {
            id: 'c2',
            quote: 'Вторая часть.',
            start: 'Первая часть. '.length,
            end: 'Первая часть. Вторая часть.'.length,
            severity: 'P1',
            status: 'open',
            source: 'author',
            text: 'Поправить вторую часть',
            createdAt: 1,
          },
        ],
      }),
    ]);
    const result = splitChapterAtSelectionInBook(base, 'ch-1', 'Вторая часть.');
    expect(result).not.toBeNull();
    const [first, second] = result!.book.chapters;
    expect(first.content + second.content).toBe('Первая часть. Вторая часть.');
    expect(first.reviewComments ?? []).toHaveLength(0);
    expect(second.reviewComments?.[0].quote).toBe('Вторая часть.');
    expect(second.reviewComments?.[0].start).toBe(0);
    expect(second.id).toBe(result!.newChapterId);
    expect(second.title).toBe('Глава 2');
  });

  it('не делит главу, если выделение не найдено', () => {
    expect(splitChapterAtSelectionInBook(book(), 'ch-1', 'нет фразы')).toBeNull();
    expect(startSceneBeforeSelectionInBook(book(), 'ch-1', 'нет фразы')).toBeNull();
  });

  it('начинает сцену перед вторым вхождением по диапазону', () => {
    const content = 'Утро. Да. Вечер. Да.';
    const at = content.lastIndexOf('Да.');
    const base = book([chapter({ content })]);
    const updated = startSceneBeforeSelectionInBook(base, 'ch-1', {
      text: 'Да.',
      start: at,
      end: at + 3,
      revision: contentRevision(content),
    });
    expect(updated).not.toBeNull();
    const next = updated!.chapters[0].content;
    expect(sceneCount(next)).toBe(2);
    expect(next.indexOf('* * *')).toBeGreaterThan(content.indexOf('Вечер.'));
  });

  it('отклоняет устаревшую ревизию выделения', () => {
    const base = book([chapter({ content: 'Первая часть. Вторая часть.' })]);
    const at = 'Первая часть. '.length;
    expect(
      splitChapterAtSelectionInBook(base, 'ch-1', {
        text: 'Вторая часть.',
        start: at,
        end: at + 'Вторая часть.'.length,
        revision: 1,
      })
    ).toBeNull();
  });

  it('оставляет определение сноски в той главе, где на неё ссылаются', () => {
    const content = 'Дом[^1].\nПотом море.\n\n[^1]: усадьба';
    const base = book([chapter({ content })]);
    const result = splitChapterAtSelectionInBook(base, 'ch-1', 'Потом море.');
    expect(result).not.toBeNull();
    const [first, second] = result!.book.chapters;
    expect(first.content).toContain('Дом[^1].');
    expect(first.content).toContain('[^1]: усадьба');
    expect(second.content).toContain('Потом море.');
    expect(second.content).not.toContain('[^1]: усадьба');
  });

  it('копирует общую сноску в обе части и перенумеровывает по главам', () => {
    const content = 'Раз[^1]. Два[^1].\n\n[^1]: общая';
    const base = book([chapter({ content })]);
    const result = splitChapterAtSelectionInBook(base, 'ch-1', 'Два[^1].');
    expect(result).not.toBeNull();
    const [first, second] = result!.book.chapters;
    expect(first.content).toContain('[^1]: общая');
    expect(second.content).toContain('Два[^1].');
    expect(second.content).toContain('[^1]: общая');

    const twoNotes = 'Первый[^1]. Второй[^2].\n\n[^1]: один\n[^2]: два';
    const numbered = splitChapterAtSelectionInBook(
      book([chapter({ content: twoNotes })]),
      'ch-1',
      'Второй[^2].'
    );
    expect(numbered!.book.chapters[0].content).toContain('[^1]: один');
    expect(numbered!.book.chapters[1].content).toContain('Второй[^1].');
    expect(numbered!.book.chapters[1].content).toContain('[^1]: два');
  });

  it('оставляет вариант сцены у первой части при разделении главы', () => {
    const base = book([
      chapter({
        content: 'Первая часть. Вторая часть.',
        sceneVariants: [
          [{ id: 'v1', title: 'Вариант', text: 'Первая часть.', createdAt: 1 }],
        ],
      }),
    ]);
    const result = splitChapterAtSelectionInBook(base, 'ch-1', 'Вторая часть.');
    expect(result).not.toBeNull();
    const [first, second] = result!.book.chapters;
    expect(first.sceneVariants?.[0]?.[0].id).toBe('v1');
    expect(second.sceneVariants).toBeUndefined();
  });

  it('объединяет варианты сцен при слиянии со следующей', () => {
    const base = book([
      chapter({
        content: 'Первая.\n\n* * *\n\nВторая.',
        sceneVariants: [
          [{ id: 'v1', title: 'Первый', text: 'Первая.', createdAt: 1 }],
          [{ id: 'v2', title: 'Второй', text: 'Вторая.', createdAt: 2 }],
        ],
      }),
    ]);
    const updated = mergeSceneWithNextInBook(base, 'ch-1', 0);
    expect(updated).not.toBeNull();
    expect(updated!.chapters[0].sceneVariants?.[0]?.map(v => v.id)).toEqual(['v1', 'v2']);
  });

  it('помечает старый итог и план устаревшими и не пускает их в контекст', () => {
    const content = 'Утро. Вечер. Корабль затонул.';
    const base = book([
      chapter({
        content,
        summary: 'Корабль затонул.',
        plan: 'Утром всё спокойно, вечером корабль тонет.',
      }),
    ]);
    const result = splitChapterAtSelectionInBook(base, 'ch-1', 'Вечер.');
    expect(result).not.toBeNull();
    const [first, second] = result!.book.chapters;
    expect(first.summary).toBe('Корабль затонул.');
    expect(first.summaryStale).toBe(true);
    expect(first.planStale).toBe(true);
    expect(first.contentHistory[0]?.summary).toBe('Корабль затонул.');
    expect(first.contentHistory[0]?.plan).toContain('корабль тонет');
    expect(second.content).toBe('Вечер. Корабль затонул.');

    const context = getRelevantContext(result!.book, 2, { registerSession: false });
    expect(context).not.toContain('Корабль затонул');
    expect(context).not.toContain('корабль тонет');
    expect(context).toContain('Фрагмент/Итог: Утро.');
  });
});
