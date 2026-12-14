import { describe, expect, it } from 'vitest';
import { Book, Chapter } from '../../types/book';
import { BookSummaries } from '../../types/summary';
import {
  MIN_ARC_CHAPTERS,
  arcThresholdWords,
  buildArcSummaries,
  buildContinuationSeed,
  buildWorkSummaryDraft,
  formatWorkSummary,
  hasChapterSummaries,
  resolveStoredSummary,
} from '../bookSummary';

function makeChapter(number: number, summary: string, wordCount: number, title?: string): Chapter {
  return {
    id: `c${number}`,
    number,
    title: title || `Глава ${number}`,
    plan: '',
    content: '',
    entitiesChanged: [],
    contentHistory: [],
    wordCount,
    ...(summary ? { summary } : {}),
  };
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Чёрный маяк',
    genre: 'Мистический детектив',
    synopsis: 'Смотритель маяка исчезает в ночь шторма.',
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('arcThresholdWords', () => {
  it('берёт верхнюю границу объёма главы, дефолт 1600', () => {
    expect(arcThresholdWords(makeBook())).toBe(1600);
    expect(
      arcThresholdWords(
        makeBook({ generationConfig: { steps: ['text'], targetChapterCount: 5, pauseBetweenChapters: false, chapterWordRange: { min: 300, max: 700 } } })
      )
    ).toBe(700);
  });
});

describe('buildArcSummaries', () => {
  it('сворачивает главы в арку по достижении объёма одной главы', () => {
    const book = makeBook({
      chapters: [
        makeChapter(1, 'Ирис находит компас.', 900),
        makeChapter(2, 'Виктор погибает на камнях.', 900),
        makeChapter(3, 'Ирис уходит в город.', 700),
      ],
    });

    const { arcs, tail } = buildArcSummaries(book);

    expect(arcs).toHaveLength(1);
    expect(arcs[0].fromChapter).toBe(1);
    expect(arcs[0].toChapter).toBe(2);
    expect(arcs[0].chapterCount).toBe(2);
    expect(arcs[0].wordCount).toBe(1800);
    expect(arcs[0].text).toContain('Ирис находит компас.');
    // Хвост остаётся отдельно и в арки не попадает.
    expect(tail.map(block => block.number)).toEqual([3]);
  });

  it('не создаёт арку из одной короткой главы (минимум глав на арку)', () => {
    const book = makeBook({
      chapters: [makeChapter(1, 'Одна глава.', 900), makeChapter(2, 'Вторая глава.', 900)],
      generationConfig: { steps: ['text'], targetChapterCount: 2, pauseBetweenChapters: false, chapterWordRange: { min: 100, max: 500 } },
    });

    const { arcs } = buildArcSummaries(book);

    expect(MIN_ARC_CHAPTERS).toBe(2);
    expect(arcs).toHaveLength(1);
    expect(arcs[0].toChapter).toBe(2);
  });

  it('игнорирует главы без саммари и сохраняет порядок номеров', () => {
    const book = makeBook({
      chapters: [
        makeChapter(2, 'Вторая.', 800),
        makeChapter(1, 'Первая.', 800),
        makeChapter(3, '', 800),
      ],
    });

    const { arcs, tail } = buildArcSummaries(book);

    expect(arcs).toHaveLength(1);
    expect(arcs[0].fromChapter).toBe(1);
    expect(arcs[0].toChapter).toBe(2);
    expect(tail).toEqual([]);
  });

  it('считает объём по тексту главы, если wordCount не проставлен', () => {
    const book = makeBook({
      chapters: [
        { ...makeChapter(1, 'Первая.', 0), content: 'слово '.repeat(900), wordCount: 0 },
        { ...makeChapter(2, 'Вторая.', 0), content: 'слово '.repeat(900), wordCount: 0 },
      ],
    });

    const { arcs } = buildArcSummaries(book);
    expect(arcs).toHaveLength(1);
    expect(arcs[0].wordCount).toBe(1800);
  });
});

describe('buildWorkSummaryDraft', () => {
  const book = makeBook({
    chapters: [
      makeChapter(1, 'Ирис находит компас.', 900, 'Маяк'),
      makeChapter(2, 'Виктор погибает на камнях.', 900, 'Схватка'),
      makeChapter(3, 'Ирис уходит в город.', 400, 'Город'),
    ],
  });

  it('собирает тело из арок и хвоста, а хвост в арки не попадает', () => {
    const draft = buildWorkSummaryDraft(book);

    expect(draft.arcs).toHaveLength(1);
    expect(draft.tail).toHaveLength(1);
    expect(draft.body).toContain('АРКА 1 · ГЛАВЫ 1–2');
    expect(draft.body).toContain('НЕ СВЁРНУТЫЕ ГЛАВЫ · ГЛАВА 3');
    expect(draft.body).toContain('Глава 3. Ирис уходит в город.');
    expect(draft.arcs[0].text).not.toContain('Ирис уходит в город.');
  });

  it('детерминирован и не мутирует книгу', () => {
    const snapshot = JSON.stringify(book);
    const first = buildWorkSummaryDraft(book);
    const second = buildWorkSummaryDraft(book);

    expect(first.body).toBe(second.body);
    expect(first.arcs).toEqual(second.arcs);
    expect(first.tail).toEqual(second.tail);
    expect(first.header).toEqual(second.header);
    expect(JSON.stringify(book)).toBe(snapshot);
  });

  it('заполняет шапку жанрами, авторами, тоном, образцом и статистикой', () => {
    const rich = makeBook({
      targetAudience: { age: 'ya', readerExpectation: 'Приключение и тайна' },
      completedAt: 12345,
      styleConfig: {
        selectedGenres: ['Мистический детектив', 'Городское фэнтези'],
        selectedAuthors: [{ authorName: 'Говард Лавкрафт', weight: 100 }],
        customToneInstructions: 'Мрачно, но с иронией',
        userQuotes: { 'Говард Лавкрафт': 'Свет маяка не гаснет никогда.' },
      },
      chapters: [makeChapter(1, 'Ирис находит компас.', 900)],
    });

    const draft = buildWorkSummaryDraft(rich);

    expect(draft.header.genres).toEqual(['Мистический детектив', 'Городское фэнтези']);
    expect(draft.header.authors).toEqual([{ name: 'Говард Лавкрафт' }]);
    expect(draft.header.tone).toBe('Мрачно, но с иронией');
    expect(draft.header.styleSample).toEqual({
      author: 'Говард Лавкрафт',
      text: 'Свет маяка не гаснет никогда.',
    });
    expect(draft.header.audience).toBe('Юношеская (YA)');
    expect(draft.header.audienceExpectation).toBe('Приключение и тайна');
    expect(draft.header.status).toBe('completed');
    expect(draft.header.completedAt).toBe(12345);
    expect(draft.header.chapterCount).toBe(1);
    expect(draft.header.totalWords).toBe(900);
  });

  it('для книги без саммари глав даёт пустое тело и понятный результат', () => {
    const empty = makeBook({ chapters: [makeChapter(1, '', 500)] });
    const draft = buildWorkSummaryDraft(empty);

    expect(hasChapterSummaries(empty)).toBe(false);
    expect(draft.body).toBe('');
    expect(draft.arcs).toEqual([]);
    expect(draft.tail).toEqual([]);
    expect(draft.header.title).toBe('Чёрный маяк');
  });
});

describe('resolveStoredSummary', () => {
  const book = makeBook({
    chapters: [makeChapter(1, 'Ирис находит компас.', 900), makeChapter(2, 'Город затих.', 900)],
  });

  it('пересобирает черновое тело (ИИ-надстройка не нужна)', () => {
    const stored: BookSummaries = {
      body: 'устаревшее тело',
      arcs: [],
      tail: [],
      updatedAt: 1,
    };
    const summary = resolveStoredSummary({ ...book, summaries: stored });

    expect(summary.ai).toBeUndefined();
    expect(summary.body).toContain('Ирис находит компас.');
  });

  it('сохраняет ИИ-тело и заметки о стилистике', () => {
    const stored: BookSummaries = {
      body: 'Полированная сводка произведения.',
      arcs: [],
      tail: [],
      styleNotes: 'Рваный ритм, короткие абзацы.',
      ai: true,
      updatedAt: 1,
    };
    const summary = resolveStoredSummary({ ...book, summaries: stored });

    expect(summary.ai).toBe(true);
    expect(summary.body).toBe('Полированная сводка произведения.');
    expect(summary.styleNotes).toBe('Рваный ритм, короткие абзацы.');
    // Каркас при этом собирается по свежим данным книги.
    expect(summary.arcs).toHaveLength(1);
  });
});

describe('formatWorkSummary', () => {
  it('стабилен и содержит шапку, тело и заметки', () => {
    const book = makeBook({
      completedAt: 999,
      styleConfig: {
        selectedGenres: ['Хоррор'],
        selectedAuthors: [{ authorName: 'Говард Лавкрафт', weight: 100 }],
      },
      chapters: [makeChapter(1, 'Ирис находит компас.', 900), makeChapter(2, 'Город затих.', 900)],
    });

    const summary = { ...buildWorkSummaryDraft(book), styleNotes: 'Густая атмосфера.' };
    const text = formatWorkSummary(summary);

    expect(text).toBe(formatWorkSummary(summary));
    expect(text).toContain('САММАРИ ПРОИЗВЕДЕНИЯ');
    expect(text).toContain('«Чёрный маяк»');
    expect(text).toContain('Жанры: Хоррор');
    // Весов больше нет: манера одна, а запись без снимка профиля всё равно
    // названа — читателю шапки нужно имя, а не проценты.
    expect(text).toContain('Манера: «Говард Лавкрафт»');
    expect(text).toContain('Статус: произведение завершено');
    expect(text).toContain('АРКА 1 · ГЛАВЫ 1–2');
    expect(text).toContain('ЗАМЕТКИ О СТИЛИСТИКЕ\nГустая атмосфера.');
  });
});

describe('buildContinuationSeed', () => {
  const source = makeBook({
    id: 'book-7',
    title: 'Чёрный маяк',
    kind: 'book',
    targetAudience: { age: 'adult' },
    generationConfig: {
      steps: ['plan', 'text'],
      targetChapterCount: 12,
      pauseBetweenChapters: true,
      chapterWordRange: { min: 800, max: 1600 },
      channel: 'pipeline',
    },
    styleConfig: {
      selectedGenres: ['Хоррор'],
      selectedAuthors: [{ authorName: 'Говард Лавкрафт', weight: 100 }],
    },
    chapters: [makeChapter(1, 'Ирис находит компас.', 900), makeChapter(2, 'Город затих.', 900)],
  });

  it('копирует жанр, стиль и аудиторию, заполняет синопсис саммари', () => {
    const seed = buildContinuationSeed(source);

    expect(seed.title).toBe('Чёрный маяк — продолжение');
    expect(seed.genre).toBe('Мистический детектив');
    expect(seed.styleConfig).toBe(source.styleConfig);
    expect(seed.targetAudience).toEqual({ age: 'adult' });
    expect(seed.kind).toBe('book');
    expect(seed.synopsis).toContain('САММАРИ ПРОИЗВЕДЕНИЯ');
    expect(seed.synopsis).toContain('Ирис находит компас.');
  });

  it('выставляет провенанс цикла и параметры прогона', () => {
    const seed = buildContinuationSeed(source, { title: 'Маяк: возвращение', targetChapterCount: 8, channel: 'api' });

    expect(seed.title).toBe('Маяк: возвращение');
    expect(seed.seriesId).toBe('book-7');
    expect(seed.continuedFrom).toEqual({ bookId: 'book-7', title: 'Чёрный маяк' });
    expect(seed.generationConfig?.targetChapterCount).toBe(8);
    expect(seed.generationConfig?.channel).toBe('api');
    expect(seed.generationConfig?.steps).toEqual(['plan', 'text', 'critique', 'revision', 'world']);
    expect(seed.generationConfig?.pauseBetweenChapters).toBe(true);
  });

  it('продолжает существующий цикл и берёт готовый текст саммари', () => {
    const seed = buildContinuationSeed(
      { ...source, seriesId: 'series-1' },
      { summary: 'Краткий итог первого тома.' }
    );

    expect(seed.seriesId).toBe('series-1');
    expect(seed.synopsis).toBe('Краткий итог первого тома.');
    expect(seed.continuedFrom.bookId).toBe('book-7');
  });
});
