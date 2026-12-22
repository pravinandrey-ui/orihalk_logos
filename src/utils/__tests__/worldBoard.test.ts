import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories';
import { sceneTexts } from '../chapterScenes';
import {
  moveSceneInBook,
  reorderScenesInBook,
  setSceneLinkInBook,
  sceneLinkAt,
} from '../worldBoard';
import { buildWorldMovement } from '../worldMovement';

function boardBook() {
  return makeBook({
    entities: {
      characters: [
        { id: 'c1', name: 'Виктор', description: '', status: 'active' },
        { id: 'c2', name: 'Марта', description: '', status: 'active' },
      ],
      locations: [
        { id: 'l1', name: 'Порт', description: '', status: 'active' },
        { id: 'l2', name: 'Маяк', description: '', status: 'active' },
      ],
      items: [],
      plotLines: [
        {
          id: 'p1',
          name: 'Тайна маяка',
          description: '',
          status: 'in_progress',
          involvedCharacters: [],
          involvedLocations: ['l2'],
        },
      ],
    },
    chapters: [
      makeChapter({
        id: 'ch1',
        number: 1,
        title: 'Прибытие',
        content: 'Виктор сошёл на берег в Порту.\n\n* * *\n\nНа маяке никого не было.',
        scenePovs: ['Виктор', 'Марта'],
      }),
    ],
  });
}

describe('ручные связи сцен', () => {
  it('пустая связь остаётся ручной и не возвращает автоподсказки', () => {
    const book = boardBook();
    const updated = setSceneLinkInBook(book, 'ch1', 0, { characterIds: [], locationIds: [], plotLineIds: [] });
    expect(updated).not.toBeNull();
    const chapter = updated!.chapters[0];
    expect(sceneLinkAt(chapter, 0)).toEqual({
      characterIds: [],
      locationIds: [],
      plotLineIds: [],
    });
    const movement = buildWorldMovement(updated!);
    expect(movement.chapters[0].scenes[0].manual).toBe(true);
    expect(movement.chapters[0].scenes[0].characters).toEqual([]);
    expect(movement.chapters[0].scenes[0].locations).toEqual([]);
  });

  it('ручная связь заменяет персонажей и локации, а сброс возвращает автоподсказки', () => {
    const book = boardBook();
    const updated = setSceneLinkInBook(book, 'ch1', 0, {
      characterIds: ['c2'],
      locationIds: ['l2'],
      plotLineIds: ['p1'],
    })!;
    const scene = buildWorldMovement(updated).chapters[0].scenes[0];
    expect(scene.characters).toEqual(['Марта']);
    expect(scene.locations).toEqual(['Маяк']);
    expect(scene.plotLines).toEqual(['Тайна маяка']);
    const reset = setSceneLinkInBook(updated, 'ch1', 0, null)!;
    expect(reset.chapters[0].sceneLinks).toBeUndefined();
    const auto = buildWorldMovement(reset).chapters[0].scenes[0];
    expect(auto.characters).toContain('Виктор');
    expect(auto.locations).toEqual(['Порт']);
  });

  it('сюжетная линия подсказывается по связанной локации', () => {
    const movement = buildWorldMovement(boardBook());
    expect(movement.chapters[0].scenes[1].plotLines).toEqual(['Тайна маяка']);
  });

  it('перестановка сцен двигает текст, POV и ручные связи', () => {
    const book = setSceneLinkInBook(boardBook(), 'ch1', 0, {
      characterIds: ['c2'],
      locationIds: [],
      plotLineIds: [],
    })!;
    const reordered = reorderScenesInBook(book, 'ch1', 0, 1)!;
    const chapter = reordered.chapters[0];
    expect(chapter.content.indexOf('На маяке')).toBeLessThan(chapter.content.indexOf('Виктор'));
    expect(chapter.scenePovs).toEqual(['Марта', 'Виктор']);
    expect(buildWorldMovement(reordered).chapters[0].scenes[1].characters).toEqual(['Марта']);
  });

  it('варианты сцены переезжают вместе со сценой при перестановке и переносе', () => {
    const book = moveBook();
    book.chapters[0].sceneVariants = [
      [{ id: 'v0', title: 'Первый вариант', text: 'Первая.', createdAt: 1 }],
      [],
      [{ id: 'v2', title: 'Третий вариант', text: 'Третья.', createdAt: 2 }],
    ];
    const reordered = reorderScenesInBook(book, 'ch1', 0, 2)!;
    expect(reordered.chapters[0].sceneVariants?.[2]?.[0].id).toBe('v0');
    expect(reordered.chapters[0].sceneVariants?.[1]?.[0].id).toBe('v2');

    const moved = moveSceneInBook(reordered, 'ch1', 1, 'ch2', 0)!;
    expect(moved.chapters[1].sceneVariants?.[0]?.[0].id).toBe('v2');
    expect(moved.chapters[0].sceneVariants?.[1]?.[0].id).toBe('v0');
  });
});

function moveBook() {
  return makeBook({
    chapters: [
      makeChapter({
        id: 'ch1',
        number: 1,
        content: 'Первая.\n\n* * *\n\nВторая.\n\n* * *\n\nТретья.',
        scenePovs: ['Виктор', 'Марта', 'Виктор'],
        sceneLinks: [
          { characterIds: ['c1', 'c1', 'c2'], locationIds: ['l1'], plotLineIds: [] },
          undefined,
          { characterIds: [], locationIds: ['l2'], plotLineIds: ['p1'] },
        ],
      }),
      makeChapter({
        id: 'ch2',
        number: 2,
        content: 'Четвёртая.\n\n* * *\n\nПятая.',
        scenePovs: ['Марта', 'Марта'],
      }),
      makeChapter({ id: 'ch3', number: 3, title: 'Пустая', content: '' }),
    ],
  });
}

function allTexts(book: ReturnType<typeof moveBook>): string[] {
  return book.chapters.flatMap(chapter => sceneTexts(chapter.content));
}

describe('moveSceneInBook', () => {
  it('переставляет сцену внутри главы вместе с POV и связями', () => {
    const next = moveSceneInBook(moveBook(), 'ch1', 0, 'ch1', 2)!;
    expect(sceneTexts(next.chapters[0].content)).toEqual(['Вторая.', 'Третья.', 'Первая.']);
    expect(next.chapters[0].scenePovs).toEqual(['Марта', 'Виктор', 'Виктор']);
    expect(sceneLinkAt(next.chapters[0], 0)).toBeUndefined();
    expect(sceneLinkAt(next.chapters[0], 1)).toEqual({
      characterIds: [],
      locationIds: ['l2'],
      plotLineIds: ['p1'],
    });
    expect(sceneLinkAt(next.chapters[0], 2)).toEqual({
      characterIds: ['c1', 'c2'],
      locationIds: ['l1'],
      plotLineIds: [],
    });
  });

  it('переносит сцену в середину другой главы', () => {
    const next = moveSceneInBook(moveBook(), 'ch1', 0, 'ch2', 1)!;
    expect(sceneTexts(next.chapters[0].content)).toEqual(['Вторая.', 'Третья.']);
    expect(sceneTexts(next.chapters[1].content)).toEqual(['Четвёртая.', 'Первая.', 'Пятая.']);
    expect(next.chapters[1].scenePovs).toEqual(['Марта', 'Виктор', 'Марта']);
    expect(sceneLinkAt(next.chapters[1], 1)).toEqual({
      characterIds: ['c1', 'c2'],
      locationIds: ['l1'],
      plotLineIds: [],
    });
    expect(sceneLinkAt(next.chapters[0], 0)).toBeUndefined();
    expect(buildWorldMovement(next).chapters[1].scenes[1].preview).toBe('Первая.');
  });

  it('переносит сцену в конец другой главы', () => {
    const next = moveSceneInBook(moveBook(), 'ch1', 0, 'ch2', 2)!;
    expect(sceneTexts(next.chapters[1].content)).toEqual(['Четвёртая.', 'Пятая.', 'Первая.']);
    expect(next.chapters[1].scenePovs).toEqual(['Марта', 'Марта', 'Виктор']);
  });

  it('переносит сцену в пустую главу как её единственную сцену', () => {
    const next = moveSceneInBook(moveBook(), 'ch1', 1, 'ch3', 0)!;
    expect(sceneTexts(next.chapters[2].content)).toEqual(['Вторая.']);
    expect(next.chapters[2].scenePovs).toEqual(['Марта']);
    expect(next.chapters[2].sceneLinks).toBeUndefined();
    expect(sceneTexts(next.chapters[0].content)).toEqual(['Первая.', 'Третья.']);
  });

  it('исходная глава с единственной сценой становится пустой', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ id: 'a', number: 1, content: 'Одна.', scenePovs: ['Виктор'] }),
        makeChapter({ id: 'b', number: 2, content: 'Другая.' }),
      ],
    });
    const next = moveSceneInBook(book, 'a', 0, 'b', 1)!;
    expect(sceneTexts(next.chapters[0].content)).toEqual([]);
    expect(next.chapters[0].scenePovs).toBeUndefined();
    expect(sceneTexts(next.chapters[1].content)).toEqual(['Другая.', 'Одна.']);
  });

  it('сохраняет суммарный текст сцен и не создаёт пустых лишних сцен', () => {
    const before = allTexts(moveBook());
    const next = moveSceneInBook(moveBook(), 'ch1', 2, 'ch2', 0)!;
    const after = allTexts(next);
    expect([...after].sort()).toEqual([...before].sort());
    expect(after.every(Boolean)).toBe(true);
    expect(next.chapters.every(chapter => !/\* \* \*\s*\n\s*\* \* \*/.test(chapter.content))).toBe(true);
  });

  it('невалидные адреса возвращают null и не меняют книгу', () => {
    const book = moveBook();
    const snapshot = structuredClone(book);
    expect(moveSceneInBook(book, 'ch1', -1, 'ch2', 0)).toBeNull();
    expect(moveSceneInBook(book, 'ch1', 3, 'ch2', 0)).toBeNull();
    expect(moveSceneInBook(book, 'ch1', 1.5, 'ch2', 0)).toBeNull();
    expect(moveSceneInBook(book, 'ch1', 0, 'ch2', -1)).toBeNull();
    expect(moveSceneInBook(book, 'ch1', 0, 'ch2', 3)).toBeNull();
    expect(moveSceneInBook(book, 'ch1', 0, 'missing', 0)).toBeNull();
    expect(moveSceneInBook(book, 'missing', 0, 'ch2', 0)).toBeNull();
    expect(moveSceneInBook(book, 'ch1', 1, 'ch1', 1)).toBeNull();
    expect(book).toEqual(snapshot);
  });
});
