import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter, TEST_NOW } from '../../test/factories';
import {
  buildSeriesPlanPrompt,
  buildSeriesSourceDigest,
  buildSeriesVolumes,
  parseSeriesPlan,
  seriesPlanStats,
  withSeriesMembership,
} from '../bookSeries';

const PLAN = {
  seriesTitle: 'Цифровое политбюро: цикл',
  volumes: [
    {
      title: 'Пробуждение',
      synopsis: 'Первый том.',
      chapters: [
        { title: 'Бункер', plan: 'Громов запускает проект.' },
        { title: 'Голос', plan: 'Сталин говорит первым.' },
      ],
    },
    {
      title: 'Созидание',
      synopsis: 'Второй том.',
      chapters: [{ title: 'Реформы', plan: 'Первый указ.' }],
    },
    {
      title: 'Наследие',
      synopsis: 'Третий том.',
      chapters: [{ title: 'Вечность', plan: 'Финальный совет.' }],
    },
  ],
};

function sourceBook() {
  return makeBook({
    id: 'source-book',
    title: 'Цифровое политбюро',
    genre: 'Научная фантастика',
    synopsis: 'Синопсис источника.',
    chapters: [makeChapter({ content: 'Исходный текст.' })],
    canon: { tense: 'past', pov: 'третье лицо', lexicon: { ban: ['контент'] } },
    styleConfig: {
      selectedGenres: ['Научная фантастика'],
      selectedAuthors: [{ authorName: 'Сухой документальный тон', weight: 100 }],
      customToneInstructions: 'Ирония без пафоса.',
    },
    finaleConfig: {
      mode: 'closed',
      lastPlan: {
        mode: 'closed',
        completeness: 10,
        verdict: 'старый план',
        suggestions: [],
        threads: [],
        chapters: [],
        chapterCountDelta: 0,
      },
    },
    generationConfig: {
      steps: ['plan', 'text'],
      targetChapterCount: 16,
      pauseBetweenChapters: true,
      chapterWordRange: { min: 1200, max: 1800 },
    },
  });
}

describe('parseSeriesPlan', () => {
  it('разбирает JSON в кодовом заборе и сохраняет планы глав', () => {
    const plan = parseSeriesPlan('```json\n' + JSON.stringify(PLAN, null, 2) + '\n```', 'Цикл');
    expect(plan?.seriesTitle).toBe('Цифровое политбюро: цикл');
    expect(plan?.volumes).toHaveLength(3);
    expect(plan?.volumes[0].chapters[0]).toEqual({
      title: 'Бункер',
      plan: 'Громов запускает проект.',
    });
  });

  it('принимает массив томов и добивает пустые названия глав', () => {
    const plan = parseSeriesPlan(
      JSON.stringify([
        { title: 'Том 1', chapters: [{ plan: 'План без названия.' }] },
        { title: 'Том 2', chapters: [{ title: 'Финал', plan: 'План.' }] },
      ])
    );
    expect(plan?.volumes).toHaveLength(2);
    expect(plan?.volumes[0].chapters[0].title).toBe('Глава 1');
  });

  it('не принимает один том и мусор', () => {
    expect(parseSeriesPlan(JSON.stringify({ volumes: [PLAN.volumes[0]] }))).toBeNull();
    expect(parseSeriesPlan('не json')).toBeNull();
    expect(parseSeriesPlan('')).toBeNull();
  });
});

describe('buildSeriesVolumes', () => {
  it('создаёт связанные тома, не трогая источник', () => {
    const source = sourceBook();
    const snapshot = JSON.stringify(source);
    const volumes = buildSeriesVolumes(source, PLAN, { now: TEST_NOW });

    expect(volumes).toHaveLength(3);
    expect(volumes[0].seriesId).toBe(source.id);
    expect(volumes[0].continuedFrom).toEqual({ bookId: source.id, title: source.title });
    expect(volumes[1].continuedFrom).toEqual({
      bookId: volumes[0].id,
      title: volumes[0].title,
    });
    expect(volumes[2].seriesId).toBe(source.id);
    expect(volumes.map(book => book.title)).toEqual(['Пробуждение', 'Созидание', 'Наследие']);
    expect(volumes[0].chapters.map(chapter => chapter.title)).toEqual(['Бункер', 'Голос']);
    expect(volumes[0].chapters[0].content).toBe('');
    expect(volumes[0].chapters[0].plan).toBe('Громов запускает проект.');
    expect(volumes[0].generationConfig?.targetChapterCount).toBe(2);
    expect(volumes[0].styleConfig?.customToneInstructions).toBe('Ирония без пафоса.');
    expect(volumes[0].canon?.tense).toBe('past');
    // Старый план финала не переезжает в новый том.
    expect(volumes[0].finaleConfig?.lastPlan).toBeUndefined();
    expect(volumes[0].entities.plotLines).toEqual([]);
    expect(volumes[0].styleConfig?.styleAvoid).toEqual([]);
    // Источник не изменён ни на байт.
    expect(JSON.stringify(source)).toBe(snapshot);
  });

  it('жанр серии побеждает неверный жанр источника', () => {
    const volumes = buildSeriesVolumes(
      sourceBook(),
      { ...PLAN, genre: 'Научная фантастика' },
      { now: TEST_NOW }
    );
    expect(volumes.every(book => book.genre === 'Научная фантастика')).toBe(true);
    // Импортированная книга могла получить чужой набор промптов — серия
    // выбирает набор по своему жанру, а не наследует эвристику источника.
    expect(volumes.every(book => book.promptSetId === 'hardSciFi')).toBe(true);
    expect(volumes.every(book => book.styleConfig?.selectedGenres)).toBe(true);
  });

  it('добавляет запреты стиля серии к стилю источника', () => {
    const source = sourceBook();
    source.styleConfig!.styleAvoid = ['старый штамп'];
    const volumes = buildSeriesVolumes(
      source,
      { ...PLAN, styleAvoid: ['повисла тишина', 'не просто X, а Y'] },
      { now: TEST_NOW }
    );
    expect(volumes[0].styleConfig?.styleAvoid).toEqual([
      'старый штамп',
      'повисла тишина',
      'не просто X, а Y',
    ]);
    expect(volumes.every(book => book.styleConfig?.styleAvoid?.length === 3)).toBe(true);
  });

  it('переносит дисклеймер в эпиграф первой главы', () => {
    const volumes = buildSeriesVolumes(
      sourceBook(),
      { ...PLAN, disclaimer: 'Все совпадения случайны.' },
      { now: TEST_NOW }
    );
    expect(volumes[0].chapters[0].epigraph).toEqual({
      text: 'Все совпадения случайны.',
      source: 'От автора',
    });
    expect(volumes[1].chapters[0].epigraph?.text).toBe('Все совпадения случайны.');
  });

  it('уважает seriesId источника и не создаёт второй цикл', () => {
    const source = { ...sourceBook(), seriesId: 'existing-series' };
    const volumes = buildSeriesVolumes(source, PLAN, { now: TEST_NOW });
    expect(volumes.every(book => book.seriesId === 'existing-series')).toBe(true);
    expect(withSeriesMembership(source, 'existing-series')).toBe(source);
  });
});

describe('buildSeriesSourceDigest', () => {
  it('собирает саммари книги, арок, хвоста и глав без пустых строк', () => {
    const book = sourceBook();
    book.summaries = {
      body: 'Сводка книги.',
      arcs: [
        {
          fromChapter: 1,
          toChapter: 2,
          chapterCount: 2,
          wordCount: 1000,
          text: 'Дуга первая.',
        },
      ],
      tail: [{ number: 3, title: 'Хвост', text: 'Хвостовая глава.' }],
      updatedAt: TEST_NOW,
    };
    book.chapters[0].summary = 'Глава первая.';
    const digest = buildSeriesSourceDigest(book);
    expect(digest).toContain('Сводка книги.');
    expect(digest).toContain('Главы 1–2: Дуга первая.');
    expect(digest).toContain('Хвост: Хвостовая глава.');
    expect(digest).toContain('Глава первая.');
  });
});

describe('seriesPlanStats', () => {
  it('считает главы и авторские листы', () => {
    const stats = seriesPlanStats(PLAN);
    expect(stats.volumes).toBe(3);
    expect(stats.chapters).toBe(4);
    expect(stats.authorSheets).toBeGreaterThan(0);
  });
});

describe('buildSeriesPlanPrompt', () => {
  it('называет объём, число томов и требует JSON', () => {
    const prompt = buildSeriesPlanPrompt(sourceBook(), {
      volumes: 3,
      chaptersPerVolume: 36,
      authorSheetsPerVolume: 15,
    });
    expect(prompt).toContain('на 3 самостоятельные книги');
    expect(prompt).toContain('36 глав');
    expect(prompt).toContain('15 авторских листов');
    expect(prompt).toContain('"volumes"');
    expect(prompt).toContain('Цифровое политбюро');
  });
});
