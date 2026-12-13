import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Chapter } from '../../types/book';
import { BriefSeed } from '../../utils/briefSeed';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook } from '../../test/factories';

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function chapter(id: string, number: number, content = ''): Chapter {
  return {
    id,
    number,
    title: `Глава ${number}`,
    plan: '',
    content,
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  };
}

const SEED: BriefSeed = {
  chapters: [
    { title: 'Открытие', plan: 'Погоня по крышам.' },
    { title: 'Финал', plan: 'Развязка.' },
  ],
  plotLines: [
    { name: 'Главный конфликт', description: 'дубль' },
    { name: 'Арка героя', description: 'арка' },
  ],
  characters: [
    { name: 'Ирис', description: 'дубль' },
    { name: 'Виктор', description: 'предатель' },
  ],
  locations: [{ name: 'Порт Кальвейн', description: 'порт' }],
};

async function setup() {
  const { useBookStore } = await import('../useBookStore');
  const book = makeBook({
    id: 'book-1',
    title: 'Книга',
    genre: 'Проза',
    synopsis: '',
    entities: {
      characters: [{ id: 'ch1', name: 'Ирис', description: '', status: 'active' }],
      locations: [],
      items: [],
      plotLines: [{ id: 'pl1', name: 'Главный конфликт', description: '', status: 'planned' }],
    },
    chapters: [chapter('c1', 1, 'Написанный текст главы.'), chapter('c2', 2)],
    createdAt: 0,
    updatedAt: 0,
  });
  useBookStore.setState({ currentBook: book });
  return useBookStore;
}

describe('applyBriefSeed', () => {
  it('заменяет болванки сидом, сохраняя главы с текстом', async () => {
    const store = await setup();
    store.getState().applyBriefSeed(SEED);

    const book = store.getState().currentBook!;
    expect(book.chapters).toHaveLength(3);
    expect(book.chapters[0].content).toBe('Написанный текст главы.');
    expect(book.chapters.map(c => c.number)).toEqual([1, 2, 3]);
    expect(book.chapters[1].title).toBe('Открытие');
    expect(book.chapters[2].title).toBe('Финал');
    // Активная глава — первая.
    expect(store.getState().activeChapterId).toBe(book.chapters[0].id);
  });

  it('сливает сущности по имени без дублей и не перезаписывает существующие', async () => {
    const store = await setup();
    store.getState().applyBriefSeed(SEED);

    const book = store.getState().currentBook!;
    expect(book.entities.characters.map(c => c.name)).toEqual(['Ирис', 'Виктор']);
    expect(book.entities.characters[0].description).toBe('');
    expect(book.entities.plotLines.map(p => p.name)).toEqual(['Главный конфликт', 'Арка героя']);
    expect(book.entities.locations.map(l => l.name)).toEqual(['Порт Кальвейн']);
  });

  /**
   * `chapters: false` — режим мастера: названия глав кладёт «Архитектор книги»,
   * а сид даёт только сущности и линии. Иначе болванки сида перетёрли бы
   * названия от модели сразу после применения.
   */
  it('не трогает главы при `chapters: false`, но применяет сущности и линии', async () => {
    const store = await setup();
    store.getState().applyBriefSeed(SEED, { chapters: false });

    const book = store.getState().currentBook!;
    expect(book.chapters).toHaveLength(2);
    expect(book.chapters.map(c => c.title)).not.toContain('Открытие');
    expect(book.entities.characters.map(c => c.name)).toEqual(['Ирис', 'Виктор']);
    expect(book.entities.plotLines.map(p => p.name)).toEqual(['Главный конфликт', 'Арка героя']);
    expect(book.entities.locations.map(l => l.name)).toEqual(['Порт Кальвейн']);
    // Провенанс применения всё равно ставится: сид применён (без глав).
    expect(typeof book.briefSeedAppliedAt).toBe('number');
  });

  it('ставит отметку применения структуры', async () => {
    const store = await setup();
    store.getState().applyBriefSeed(SEED);

    expect(typeof store.getState().currentBook!.briefSeedAppliedAt).toBe('number');
  });

  it('нормализует длинные названия глав сида', async () => {
    const store = await setup();
    store.getState().applyBriefSeed({
      ...SEED,
      chapters: [
        {
          title: 'Та ночь, когда всё изменилось и никто об этом не пожалел…',
          plan: 'Погоня.',
        },
      ],
    });

    const seeded = store.getState().currentBook!.chapters[1];
    expect(seeded.title.split(' ')).toHaveLength(7);
    expect(seeded.title.endsWith('…')).toBe(false);
  });

  it('повторный разбор брифа снимает отметку — структура устарела', async () => {
    const store = await setup();
    store.getState().applyBriefSeed(SEED);
    store.getState().setCreativeBrief({ conflict: 'Новый конфликт' });

    expect(store.getState().currentBook!.briefSeedAppliedAt).toBeUndefined();
  });

  it('идемпотентен: повторный вызов не плодит главы и сущности', async () => {
    const store = await setup();
    store.getState().applyBriefSeed(SEED);
    store.getState().applyBriefSeed(SEED);

    const book = store.getState().currentBook!;
    expect(book.chapters).toHaveLength(3);
    expect(book.entities.characters).toHaveLength(2);
    expect(book.entities.plotLines).toHaveLength(2);
    expect(book.entities.locations).toHaveLength(1);
  });
});
