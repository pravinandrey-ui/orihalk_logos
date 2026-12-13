import { describe, it, expect, afterEach } from 'vitest';
import {
  CONTEXT_CACHE_LIMIT,
  contextCacheSize,
  getRelevantContext,
  invalidateContextCache,
} from '../contextBuilder';
import { buildReusedMessages, recordTurn, resetContextSession } from '../contextSession';
import { useSettingsStore, DEFAULT_CONTEXT_DEPTH } from '../../stores/useSettingsStore';
import type { Book } from '../../types/book';

function makeBook(): Book {
  return {
    id: 'b1',
    title: 'Тестовая книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис истории',
    updatedAt: 1,
    entities: {
      characters: [
        {
          id: 'c1',
          name: 'Ария',
          status: 'active',
          description: 'героиня',
          location: 'Лес',
          inventory: ['меч'],
          goals: 'месть',
          fears: 'тьма',
        },
      ],
      locations: [{ id: 'l1', name: 'Лес', status: 'active', description: 'тёмный лес' }],
      items: [{ id: 'i1', name: 'Меч', status: 'active', ownerId: 'c1', description: 'клинок' }],
      plotLines: [{ id: 'p1', name: 'Месть', status: 'in_progress', description: 'линия мести' }],
    },
    chapters: [{ id: 'ch1', number: 1, title: 'Начало', content: 'Текст первой главы', plan: 'План' }],
  } as unknown as Book;
}

describe('getRelevantContext', () => {
  it('includes concept, characters, items and previous chapters', () => {
    invalidateContextCache();
    const ctx = getRelevantContext(makeBook(), 2);
    expect(ctx).toContain('Тестовая книга');
    expect(ctx).toContain('Ария');
    expect(ctx).toContain('АКТИВЕН');
    expect(ctx).toContain('Меч');
    expect(ctx).toContain('КРАТКОЕ СОДЕРЖАНИЕ ПРЕДЫДУЩИХ ГЛАВ');
  });

  it('показывает закрытые линии с главой и «как закрыта» (не выбрасывает их)', () => {
    invalidateContextCache();
    const book = makeBook();
    book.entities.plotLines = [
      { id: 'p1', name: 'Месть', status: 'in_progress', description: 'линия мести' },
      {
        id: 'p2',
        name: 'Тайна маяка',
        status: 'resolved',
        description: 'линия тайны',
        resolutionChapter: 1,
        resolutionSummary: 'Смотритель оказался братом.',
      },
    ];

    const ctx = getRelevantContext(book, 3);

    expect(ctx).toContain('ЗАКРЫТЫЕ СЮЖЕТНЫЕ ЛИНИИ');
    expect(ctx).toContain('глава закрытия: 1');
    expect(ctx).toContain('как закрыта: Смотритель оказался братом.');
    // Открытая линия остаётся в активной секции, закрытая — нет.
    expect(ctx).toContain('АКТИВНЫЕ СЮЖЕТНЫЕ ЛИНИИ');
  });

  it('пересобирает контекст, когда меняется «как закрыта»', () => {
    invalidateContextCache();
    const book = makeBook();
    book.entities.plotLines = [
      {
        id: 'p2',
        name: 'Тайна маяка',
        status: 'resolved',
        description: 'тайна',
        resolutionChapter: 1,
        resolutionSummary: 'Первая развязка.',
      },
    ];
    const before = getRelevantContext(book, 2);

    book.entities.plotLines[0].resolutionSummary = 'Другая развязка.';

    const after = getRelevantContext(book, 2);
    expect(after).toContain('Другая развязка.');
    expect(after).not.toBe(before);
  });

  it('не сбрасывает кэш главы из-за правки будущей главы', () => {
    invalidateContextCache();
    const book = makeBook();
    book.chapters.push(
      { id: 'ch2', number: 2, title: 'Дальше', content: 'Текст второй' } as Book['chapters'][number],
      { id: 'ch3', number: 3, title: 'Будущее', content: 'Текст третьей' } as Book['chapters'][number]
    );
    getRelevantContext(book, 2);
    const size = contextCacheSize();
    book.chapters[2].content = 'Будущая глава переписана';
    getRelevantContext(book, 2);
    expect(contextCacheSize()).toBe(size);
  });

  it('caches by entities hash', () => {
    invalidateContextCache();
    const book = makeBook();
    const first = getRelevantContext(book, 2);
    const second = getRelevantContext(book, 2);
    expect(second).toBe(first);
  });

  it('recomputes when a prompt-relevant field changes (entity status)', () => {
    invalidateContextCache();
    const book = makeBook();
    const before = getRelevantContext(book, 2);

    book.entities.characters[0].status = 'deceased';

    const after = getRelevantContext(book, 2);
    expect(after).toContain('ПОГИБ');
    expect(after).not.toBe(before);
  });

  it('recomputes when rendered entity text changes (name/description/goals/fears)', () => {
    type Character = Book['entities']['characters'][number];
    const cases: Array<{ field: string; mutate: (c: Character) => void; expected: string }> = [
      { field: 'name', mutate: c => (c.name = 'Ария Ночная'), expected: 'Ария Ночная' },
      {
        field: 'description',
        mutate: c => (c.description = 'новая героиня'),
        expected: 'новая героиня',
      },
      { field: 'goals', mutate: c => (c.goals = 'спасти брата'), expected: 'спасти брата' },
      { field: 'fears', mutate: c => (c.fears = 'огонь'), expected: 'огонь' },
    ];

    for (const { field, mutate, expected } of cases) {
      invalidateContextCache();
      const book = makeBook();
      const before = getRelevantContext(book, 2);

      mutate(book.entities.characters[0]);

      const after = getRelevantContext(book, 2);
      expect(after, field).toContain(expected);
      expect(after, field).not.toBe(before);
    }
  });

  it('recomputes when lore beyond the old 200-char window changes', () => {
    invalidateContextCache();
    const book = makeBook();
    const prefix = 'Л'.repeat(250);
    book.entities.characters[0].details = `${prefix} СТАРЫЙ_ЛОР`;
    const before = getRelevantContext(book, 2);

    book.entities.characters[0].details = `${prefix} НОВЫЙ_ЛОР`;
    const after = getRelevantContext(book, 2);

    expect(after).toContain('НОВЫЙ_ЛОР');
    expect(after).not.toBe(before);
  });

  it('recomputes when location inhabitants change', () => {
    invalidateContextCache();
    const book = makeBook();
    book.entities.locations[0].currentInhabitants = ['c1'];
    const before = getRelevantContext(book, 2);
    expect(before).toContain('Обитатели: Ария');

    book.entities.locations[0].currentInhabitants = [];
    const after = getRelevantContext(book, 2);

    expect(after).not.toContain('Обитатели: Ария');
    expect(after).not.toBe(before);
  });

  it('вытесняет старые записи, когда кэш превышает лимит', () => {
    invalidateContextCache();

    for (let i = 0; i < CONTEXT_CACHE_LIMIT + 5; i += 1) {
      const book = makeBook();
      book.id = `limit-book-${i}`;
      book.title = `Книга ${i}`;
      getRelevantContext(book, 2);
    }

    expect(contextCacheSize()).toBe(CONTEXT_CACHE_LIMIT);
  });

  it('does not rebuild on unrelated edits (updatedAt only)', () => {
    invalidateContextCache();
    const book = makeBook();
    const first = getRelevantContext(book, 2);

    // updatedAt меняется на любую правку и в промпт не входит — контекст не пересобирается.
    book.updatedAt = 999;

    const second = getRelevantContext(book, 2);
    expect(second).toBe(first);
  });

  it('excludes the analysed chapter from the previous-chapters section', () => {
    invalidateContextCache();
    const book = makeBook();
    const marker = 'УНИКАЛЬНЫЙ_МАРКЕР_ВТОРОЙ_ГЛАВЫ';
    book.chapters.push({
      id: 'ch2',
      number: 2,
      title: 'Вторая',
      plan: 'План 2',
      content: marker,
    } as unknown as (typeof book.chapters)[number]);

    // Для целевой главы 2 её собственный текст в «предыдущих главах» не появляется.
    expect(getRelevantContext(book, 2)).not.toContain(marker);
    // Для главы 3 глава 2 уже входит в «предыдущие главы».
    expect(getRelevantContext(book, 3)).toContain(marker);
  });

  it('invalidateContextCache clears entries', () => {
    const book = makeBook();
    const first = getRelevantContext(book, 2);
    invalidateContextCache('b1');
    const rebuilt = getRelevantContext(book, 2);
    expect(rebuilt).toBe(first);
  });
});

describe('focused context mode (Путь A)', () => {
  afterEach(() => {
    invalidateContextCache();
    useSettingsStore.getState().setContextDepth(DEFAULT_CONTEXT_DEPTH);
  });

  function canonBook(): Book {
    const book = makeBook();
    book.entities.characters[0].canonFacts = ['не умеет плавать'];
    book.entities.characters[0].details = 'ДЛИННЫЙ_ЛОР_АРИИ';
    book.entities.characters.push({
      id: 'c2',
      name: 'Борис',
      status: 'active',
      description: 'фоновый персонаж',
      canonFacts: ['боится воды'],
      details: 'ДЛИННЫЙ_ЛОР_БОРИСА',
    } as unknown as (typeof book.entities.characters)[number]);
    return book;
  }

  it('keeps canon/lore only for the entities in frame and indexes the rest', () => {
    const ctx = getRelevantContext(canonBook(), 2, {
      mode: 'focused',
      focusText: 'Ария подняла меч.',
    });

    expect(ctx).toContain('Инварианты: не умеет плавать');
    expect(ctx).toContain('ДЛИННЫЙ_ЛОР_АРИИ');
    expect(ctx).toContain('ПРОЧИЕ СУЩНОСТИ МИРА (индекс)');
    expect(ctx).toContain('Борис (активен)');
    // Неупомянутая сущность не тянет за собой свой лор.
    expect(ctx).not.toContain('ДЛИННЫЙ_ЛОР_БОРИСА');
  });

  it('pulls a referenced entity into the frame', () => {
    const ctx = getRelevantContext(canonBook(), 2, { mode: 'focused', focusText: 'Борис молчал.' });

    expect(ctx).toContain('ДЛИННЫЙ_ЛОР_БОРИСА');
    expect(ctx).toContain('Инварианты: боится воды');
  });

  it('caps the lore of every entity in full mode and omits the index', () => {
    const book = canonBook();
    book.entities.characters[0].details = 'Л'.repeat(500);

    const ctx = getRelevantContext(book, 2);

    expect(ctx).toContain('Л'.repeat(400));
    expect(ctx).not.toContain('Л'.repeat(401));
    expect(ctx).not.toContain('ПРОЧИЕ СУЩНОСТИ МИРА (индекс)');
    // Остальной мир всё равно присутствует целиком — режим `full` не фильтрует.
    expect(ctx).toContain('ДЛИННЫЙ_ЛОР_БОРИСА');
  });

  it('recomputes the context when canon facts change', () => {
    const book = canonBook();
    const before = getRelevantContext(book, 2, { mode: 'focused', focusText: 'Ария' });

    book.entities.characters[0].canonFacts = ['не умеет плавать', 'боится огня'];
    const after = getRelevantContext(book, 2, { mode: 'focused', focusText: 'Ария' });

    expect(after).not.toBe(before);
    expect(after).toContain('боится огня');
  });

  it('recomputes the context when the focus text changes', () => {
    const book = canonBook();

    const ariaOnly = getRelevantContext(book, 2, { mode: 'focused', focusText: 'Ария' });
    const borisOnly = getRelevantContext(book, 2, { mode: 'focused', focusText: 'Борис' });

    expect(borisOnly).not.toBe(ariaOnly);
    expect(ariaOnly).not.toContain('ДЛИННЫЙ_ЛОР_БОРИСА');
    expect(borisOnly).toContain('ДЛИННЫЙ_ЛОР_БОРИСА');
  });

  it('keeps the cached context for an identical focus', () => {
    const book = canonBook();

    const first = getRelevantContext(book, 2, { mode: 'focused', focusText: 'Ария' });
    const second = getRelevantContext(book, 2, { mode: 'focused', focusText: 'Ария' });

    expect(second).toBe(first);
  });
});

describe('context depth setting', () => {
  afterEach(() => {
    useSettingsStore.getState().setContextDepth(DEFAULT_CONTEXT_DEPTH);
    invalidateContextCache();
  });

  function bookWithChapters(): Book {
    const book = makeBook();
    for (const n of [2, 3, 4]) {
      book.chapters.push({
        id: `ch${n}`,
        number: n,
        title: `Глава ${n}`,
        plan: `План ${n}`,
        content: `МАРКЕР_ГЛАВЫ_${n}`,
      } as unknown as (typeof book.chapters)[number]);
    }
    return book;
  }

  it('excludes previous chapters entirely when depth is 0', () => {
    const book = bookWithChapters();
    useSettingsStore.getState().setContextDepth(0);

    const ctx = getRelevantContext(book, 5);

    expect(ctx).not.toContain('МАРКЕР_ГЛАВЫ_4');
    expect(ctx).not.toContain('КРАТКОЕ СОДЕРЖАНИЕ ПРЕДЫДУЩИХ ГЛАВ');
    expect(ctx).toContain('глубина контекста = 0');
  });

  it('includes exactly `depth` previous chapters', () => {
    const book = bookWithChapters();
    useSettingsStore.getState().setContextDepth(2);

    const ctx = getRelevantContext(book, 5);

    expect(ctx).toContain('МАРКЕР_ГЛАВЫ_4');
    expect(ctx).toContain('МАРКЕР_ГЛАВЫ_3');
    expect(ctx).not.toContain('МАРКЕР_ГЛАВЫ_2');
  });

  it('invalidates the cached context when depth changes', () => {
    const book = bookWithChapters();

    useSettingsStore.getState().setContextDepth(3);
    const deep = getRelevantContext(book, 5);
    expect(deep).toContain('МАРКЕР_ГЛАВЫ_2');

    useSettingsStore.getState().setContextDepth(1);
    const shallow = getRelevantContext(book, 5);
    expect(shallow).not.toContain('МАРКЕР_ГЛАВЫ_3');
    expect(shallow).not.toBe(deep);
  });
});

/**
 * Хроника по графу повествования.
 *
 * Для линейной книги результат прежний (его держат тесты глубины выше), а у
 * слияния хронику обязаны составить **обе** линии: глава, собранная из двух
 * веток, иначе пишется так, будто второй ветки не было.
 */
describe('хроника по графу повествования', () => {
  afterEach(() => {
    useSettingsStore.getState().setContextDepth(DEFAULT_CONTEXT_DEPTH);
    invalidateContextCache();
  });

  function mergeBook(variantPredecessors: string[] = ['ch-m2', 'ch-v1']): Book {
    const base = makeBook();
    base.chapters = [
      { id: 'ch-m1', number: 1, title: 'Начало', plan: 'План 1', content: 'МАРКЕР_НАЧАЛА' },
      { id: 'ch-m2', number: 2, title: 'Развилка', plan: 'План 2', content: 'МАРКЕР_РАЗВИЛКИ', predecessorIds: ['ch-m1'] },
      { id: 'ch-m3', number: 3, title: 'Основная линия', plan: 'План 3', content: 'МАРКЕР_ОСНОВНОЙ', predecessorIds: ['ch-m2'] },
      { id: 'ch-v1', number: 4, title: 'Вариант', plan: 'План 4', content: 'МАРКЕР_ВАРИАНТА', branchId: 'br1', predecessorIds: ['ch-m2'] },
      { id: 'ch-m4', number: 5, title: 'Слияние', plan: 'План 5', content: '', predecessorIds: variantPredecessors },
    ] as unknown as Book['chapters'];
    base.branches = [{ id: 'br1', title: 'Ирис уходит', forkChapterId: 'ch-m2' }];
    return base;
  }

  it('слияние видит линии обеих веток', () => {
    useSettingsStore.getState().setContextDepth(3);

    const ctx = getRelevantContext(mergeBook(), 5);

    expect(ctx).toContain('МАРКЕР_ОСНОВНОЙ');
    expect(ctx).toContain('МАРКЕР_ВАРИАНТА');
    // Глубина держится: самая старая глава в хронику не попадает.
    expect(ctx).not.toContain('МАРКЕР_НАЧАЛА');
  });

  it('смена предков пересобирает контекст (ключ кэша учитывает граф)', () => {
    useSettingsStore.getState().setContextDepth(3);

    const before = getRelevantContext(mergeBook(), 5);
    const after = getRelevantContext(mergeBook(['ch-m3']), 5);

    expect(after).not.toBe(before);
    expect(before).toContain('МАРКЕР_ВАРИАНТА');
    expect(after).not.toContain('МАРКЕР_ВАРИАНТА');
  });
});

describe('context build session registration', () => {
  afterEach(() => {
    resetContextSession();
    invalidateContextCache();
  });

  /**
   * Регистрация сессии видна по её главному следствию: смена пары
   * «книга + глава» сбрасывает историю обменов. Отдельного геттера «префикс
   * контекста» в модуле больше нет — его читали только эти тесты.
   */
  it('registers the built context as a new session by default', () => {
    invalidateContextCache();
    resetContextSession();
    recordTurn('система', 'вопрос прошлой главы', 'ответ прошлой главы');
    expect(buildReusedMessages('система')).toHaveLength(2);

    getRelevantContext(makeBook(), 2);

    expect(buildReusedMessages('система')).toHaveLength(0);
  });

  it('skips session registration when asked (used by cost estimates)', () => {
    invalidateContextCache();
    resetContextSession();
    recordTurn('система', 'вопрос прошлой главы', 'ответ прошлой главы');

    getRelevantContext(makeBook(), 2, { registerSession: false });

    expect(buildReusedMessages('система')).toHaveLength(2);
  });
});
