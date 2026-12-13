import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import {
  canDragChapter,
  canMoveChapter,
  collectionProgress,
  fallbackStoryTitle,
  repairStoryStructure,
  resolveStories,
  storyIdForInsertIndex,
  storyIdOfChapter,
  storyOfChapter,
  storyPosition,
  targetStoryId,
} from '../storyStructure';

function chapter(
  number: number,
  storyId?: string,
  overrides: Partial<Chapter> = {}
): Chapter {
  return {
    id: `ch-${number}`,
    number,
    title: `Глава ${number}`,
    plan: '',
    content: 'Текст.',
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 1,
    ...(storyId ? { storyId } : {}),
    ...overrides,
  };
}

function collection(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Сборник',
    genre: 'Проза',
    synopsis: '',
    kind: 'collection',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    stories: [
      { id: 's1', title: 'Тихий омут' },
      { id: 's2', title: '' },
    ],
    collectionConfig: { chaptersPerStory: 2 },
    chapters: [chapter(1, 's1'), chapter(2, 's1'), chapter(3, 's2')],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('resolveStories', () => {
  it('не выдумывает структуру книги и рассказа', () => {
    expect(resolveStories(collection({ kind: 'book' }))).toEqual([]);
    expect(resolveStories(collection({ kind: 'story' }))).toEqual([]);
    expect(resolveStories(collection({ stories: [] }))).toEqual([]);
    expect(resolveStories(null)).toEqual([]);
  });

  it('группирует смежные главы и подставляет названия рассказов', () => {
    const stories = resolveStories(collection());

    expect(stories.map(story => story.title)).toEqual(['Тихий омут', fallbackStoryTitle(2)]);
    expect(stories[0].chapters.map(ch => ch.number)).toEqual([1, 2]);
    expect(stories[1].chapters.map(ch => ch.number)).toEqual([3]);
  });

  it('относит главу с неизвестным storyId к первому рассказу', () => {
    const book = collection({
      chapters: [chapter(1, 's1'), chapter(2, 'unknown'), chapter(3, 's2')],
    });

    const stories = resolveStories(book);
    expect(stories[0].chapters.map(ch => ch.number)).toEqual([1, 2]);
  });

  it('считает рассказ написанным только при тексте во всех главах', () => {
    const book = collection({
      chapters: [chapter(1, 's1'), chapter(2, 's1', { content: '   ' }), chapter(3, 's2')],
    });

    const stories = resolveStories(book);
    expect(stories[0].written).toBe(false);
    expect(stories[1].written).toBe(true);
  });
});

describe('storyPosition и storyOfChapter', () => {
  it('показывает позицию главы внутри рассказа', () => {
    expect(storyPosition(collection(), 3)).toEqual({
      storyIndex: 2,
      storyCount: 2,
      chapterIndex: 1,
      chapterCount: 1,
      storyTitle: fallbackStoryTitle(2),
    });
  });

  it('возвращает null без структуры рассказов', () => {
    expect(storyPosition(collection({ kind: 'book' }), 1)).toBeNull();
    expect(storyPosition(collection(), 99)).toBeNull();
    expect(storyOfChapter(collection({ kind: 'book' }), 1)).toBeNull();
  });

  it('находит рассказ главы', () => {
    expect(storyOfChapter(collection(), 2)?.id).toBe('s1');
  });
});

describe('collectionProgress', () => {
  it('считает написанные главы и рассказы', () => {
    const book = collection({
      chapters: [chapter(1, 's1'), chapter(2, 's1'), chapter(3, 's2', { content: '' })],
    });

    expect(collectionProgress(book)).toEqual({
      storyCount: 2,
      writtenStories: 1,
      chapterCount: 3,
      writtenChapters: 2,
      percent: 67,
    });
  });

  it('не делит на ноль в пустом сборнике', () => {
    expect(collectionProgress(collection({ chapters: [] })).percent).toBe(0);
    expect(collectionProgress(null).chapterCount).toBe(0);
  });
});

describe('targetStoryId и storyIdForInsertIndex', () => {
  it('берёт рассказ активной главы, иначе первый', () => {
    expect(targetStoryId(collection(), 'ch-3')).toBe('s2');
    expect(targetStoryId(collection(), 'ch-999')).toBe('s1');
    expect(targetStoryId(collection({ kind: 'book' }), 'ch-1')).toBeNull();
  });

  it('даёт перенесённой главе рассказ соседа, а без соседей — первый', () => {
    const book = collection();
    const without = book.chapters.filter(ch => ch.number !== 2);
    // Вставка между главами 1 и 3 — рассказ предыдущей главы (s1).
    expect(storyIdForInsertIndex(book, without, 1)).toBe('s1');
    // Вставка в начало — рассказ следующей главы (s1).
    expect(storyIdForInsertIndex(book, without, 0)).toBe('s1');
  });

  it('не теряет storyId главы без структуры', () => {
    expect(storyIdOfChapter(collection({ kind: 'book' }), chapter(1, 's1'))).toBeUndefined();
    expect(storyIdOfChapter(collection(), chapter(1, 's1'))).toBe('s1');
  });
});

describe('canDragChapter и canMoveChapter', () => {
  it('не ограничивает книги и рассказы без структуры сборника', () => {
    const novel = collection({ kind: 'book' });
    const shortStory = collection({ kind: 'story', chapters: [chapter(1)] });

    expect(canDragChapter(novel, 0)).toBe(true);
    expect(canMoveChapter(novel, 0, 2)).toBe(true);
    // Единственная глава рассказа не запрещена: рассказов у такой книги нет.
    expect(canDragChapter(shortStory, 0)).toBe(true);
    expect(canMoveChapter(null, 0, 1)).toBe(true);
  });

  it('не даёт унести единственную главу рассказа', () => {
    // Глава 3 — единственная в рассказе s2: перенос оставил бы рассказ без глав.
    expect(canDragChapter(collection(), 2)).toBe(false);
    expect(canMoveChapter(collection(), 2, 0)).toBe(false);
    // Главы рассказа из двух глав переносятся свободно.
    expect(canDragChapter(collection(), 0)).toBe(true);
    expect(canMoveChapter(collection(), 0, 2)).toBe(true);
  });

  it('не считает переносом «на себя» и невалидный адрес', () => {
    const book = collection();
    expect(canMoveChapter(book, 2, 2)).toBe(true);
    expect(canMoveChapter(book, 2, 9)).toBe(true);
    expect(canMoveChapter(book, -1, 0)).toBe(true);
    // Индекс без главы — тащить нечего.
    expect(canDragChapter(book, 9)).toBe(false);
  });

  it('главу без известного storyId переносить не мешает', () => {
    const book = collection({ chapters: [chapter(1), chapter(2, 's2')] });

    expect(canDragChapter(book, 0)).toBe(true);
  });
});

describe('repairStoryStructure', () => {
  it('не трогает книгу и рассказ', () => {
    const book = collection({ kind: 'book' });
    expect(repairStoryStructure(book)).toBe(book);
  });

  it('идемпотентна и чинит названия, storyId и конфиг', () => {
    const book = collection({
      stories: [
        { id: 's1', title: '  ' },
        { id: '', title: 'Второй' },
      ],
      collectionConfig: { chaptersPerStory: 9 },
      chapters: [chapter(1), chapter(2, 's1'), chapter(3, 'ghost')],
    });

    const repaired = repairStoryStructure(book);
    expect(repaired.stories?.[0].title).toBe(fallbackStoryTitle(1));
    expect(repaired.stories?.[1].title).toBe('Второй');
    expect(repaired.stories?.[1].id).not.toBe('');
    expect(repaired.collectionConfig?.chaptersPerStory).toBe(2);
    expect(repaired.chapters.map(ch => ch.storyId)).toEqual(['s1', 's1', 's1']);
    expect(repairStoryStructure(repaired)).toBe(repaired);
  });

  it('не создаёт структуру пустому сборнику', () => {
    const book = collection({ stories: [], chapters: [] });
    expect(repairStoryStructure(book)).toBe(book);
  });

  it('держит границы рассказов смежными', () => {
    const book = collection({
      chapters: [chapter(1, 's1'), chapter(2, 's2'), chapter(3, 's1')],
    });

    const repaired = repairStoryStructure(book);
    expect(repaired.chapters.map(ch => ch.storyId)).toEqual(['s1', 's2', 's2']);
  });
});
