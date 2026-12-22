import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useBookStore } from '../useBookStore';
import type { ExtractedEntityDiff } from '../../types/agent';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Минимальный валидный дифф: один новый персонаж и эмоциональный балл. */
function diffWithCharacter(name: string): ExtractedEntityDiff {
  return {
    summaryOfEvents: 'Герой входит в комнату.',
    emotionalScore: 3,
    charactersToCreate: [
      {
        name,
        description: 'Гость с севера.',
        status: 'active',
        inventory: [],
        canonFacts: [],
        details: '',
        importance: 'main',
        sourceQuote: '',
      },
    ],
    charactersToUpdate: [],
    locationsToCreate: [],
    locationsToUpdate: [],
    itemsToCreate: [],
    itemsToUpdate: [],
    plotLinesToCreate: [],
    plotLinesToUpdate: [],
  };
}

describe('useBookStore: отмена применения изменений мира', () => {
  it('отброшенный проверкой цитат дифф не закрывает главу', () => {
    const book = useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore
      .getState()
      .applyEntityDiff(chapterId, diffWithCharacter('Ивар'), { actualize: false });

    const applied = useBookStore.getState().currentBook!;
    // Записи из ответа всё равно применяются, но маркер «Мир закрыт» не растёт:
    // глава остаётся в очереди актуализации и будет разобрана ещё раз.
    expect(applied.entities.characters).toHaveLength(1);
    expect(applied.bibleActualizedThroughChapter).toBeUndefined();
    expect(applied.bibleActualizedChapterIds ?? []).not.toContain(chapterId);
  });

  it('применение диффа записывает главу в список учтённых по id', () => {
    const book = useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore.getState().applyEntityDiff(chapterId, diffWithCharacter('Ивар'));

    expect(useBookStore.getState().currentBook?.bibleActualizedChapterIds).toContain(chapterId);
    expect(useBookStore.getState().undoLastEntityApply()).toBe(true);
    expect(useBookStore.getState().currentBook?.bibleActualizedChapterIds).toBeUndefined();
  });

  it('применить → отменить возвращает Библию и лог главы', () => {
    const book = useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;
    const before = JSON.parse(JSON.stringify(useBookStore.getState().currentBook!.entities));

    useBookStore.getState().applyEntityDiff(chapterId, diffWithCharacter('Ивар'));

    const applied = useBookStore.getState().currentBook!;
    expect(applied.entities.characters).toHaveLength(1);
    expect(applied.entities.characters[0].name).toBe('Ивар');
    expect(applied.chapters[0].entitiesChanged).toHaveLength(1);
    expect(applied.chapters[0].emotionalScore).toBe(3);

    expect(useBookStore.getState().undoLastEntityApply()).toBe(true);

    const reverted = useBookStore.getState().currentBook!;
    expect(reverted.entities).toEqual(before);
    expect(reverted.chapters[0].entitiesChanged).toEqual([]);
    expect(reverted.chapters[0].emotionalScore).toBeUndefined();
    // Отменять можно только один шаг.
    expect(useBookStore.getState().undoLastEntityApply()).toBe(false);
  });

  it('снимок не портится мутацией массивов при повторном применении', () => {
    const book = useBookStore.getState().createNewBook('Тестовая', 'Фэнтези', 'Идея');
    const chapterId = book.chapters[0].id;

    useBookStore.getState().applyEntityDiff(chapterId, diffWithCharacter('Ивар'));
    useBookStore.getState().applyEntityDiff(chapterId, diffWithCharacter('Мира'));

    // Второй снимок — состояние после первого применения: откат должен
    // оставить ровно одного персонажа.
    expect(useBookStore.getState().undoLastEntityApply()).toBe(true);
    const reverted = useBookStore.getState().currentBook!;
    expect(reverted.entities.characters.map(c => c.name)).toEqual(['Ивар']);
  });

  it('не отменяет снимок другой книги', () => {
    const first = useBookStore.getState().createNewBook('Первая', 'Проза', 'Идея');
    useBookStore.getState().applyEntityDiff(first.chapters[0].id, diffWithCharacter('Ивар'));

    useBookStore.getState().createNewBook('Вторая', 'Проза', 'Идея');
    expect(useBookStore.getState().undoLastEntityApply()).toBe(false);
  });

  it('пишет историю изменений персонажа из «Мира» и откатывает её вместе с диффом', () => {
    useBookStore.getState().createNewBook('Мир и история', 'Проза', 'Идея');
    const chapterId = useBookStore.getState().currentBook!.chapters[0].id;
    useBookStore.getState().addCharacter({ name: 'Ивар', description: 'Моряк.', status: 'active' });

    const diff: ExtractedEntityDiff = {
      ...diffWithCharacter('Мира'),
      charactersToCreate: [],
      charactersToUpdate: [
        {
          name: 'Ивар',
          appearance: 'Седой',
          age: 42,
          personality: 'Суровый',
          position: 'Капитан',
          location: 'Порт',
          addedInventory: [],
          removedInventory: [],
          canonFacts: [],
          sourceQuote: '',
        },
      ],
    };
    useBookStore.getState().applyEntityDiff(chapterId, diff);

    const withHistory = useBookStore.getState().currentBook!;
    expect(withHistory.characterHistory).toHaveLength(1);
    expect(withHistory.characterHistory![0].source).toBe('world');
    expect(withHistory.characterHistory![0].changes).toHaveLength(5);
    expect(withHistory.entities.characters.find(c => c.name === 'Ивар')?.appearance).toBe('Седой');

    expect(useBookStore.getState().undoLastEntityApply()).toBe(true);
    expect(useBookStore.getState().currentBook?.characterHistory).toBeUndefined();
  });
});
