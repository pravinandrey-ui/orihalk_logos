import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter, TEST_NOW } from '../../test/factories';
import { DEFAULT_PIPELINE } from '../../types/pipeline';
import { resolveRunStages } from '../pipelineResolve';
import {
  buildSeriesCanonDigest,
  buildSeriesCanonPrompt,
  buildSeriesPlanPrompt,
  parseSeriesCanonSuggestion,
  buildSeriesSourceDigest,
  buildSeriesVolumes,
  parseSeriesPlan,
  seriesPlanStats,
  seriesPlanWarnings,
  withSeriesMembership,
} from '../bookSeries';

const PLAN = {
  seriesTitle: 'Цифровое политбюро: цикл',
  volumes: [
    {
      title: 'Пробуждение',
      period: '2026–2027',
      synopsis: 'Первый том.',
      canonEntities: {
        characters: [
          { name: 'Лена Громова', role: 'дочь создателя', voice: 'вопросы, ирония' },
        ],
        locations: [{ name: 'Бункер', role: 'штаб проекта' }],
        items: [{ name: 'Журнал 7Б', role: 'доказательство' }],
      },
      chapters: [
        { title: 'Бункер', plan: 'Громов запускает проект.' },
        { title: 'Голос', plan: 'Сталин говорит первым.' },
      ],
    },
    {
      title: 'Созидание',
      period: '2027–2031',
      synopsis: 'Второй том.',
      canonEntities: {
        characters: [{ name: 'Вера Крылова', role: 'аналитик', voice: 'даты и номера дел' }],
      },
      chapters: [{ title: 'Реформы', plan: 'Первый указ.' }],
    },
    {
      title: 'Наследие',
      period: '2032–2133',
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
    entities: {
      characters: [
        {
          id: 'char-gromov',
          name: 'Виктор Громов',
          description: 'Создатель проекта.',
          status: 'active',
        },
      ],
      locations: [],
      items: [],
      plotLines: [],
    },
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

describe('buildSeriesPlanPrompt', () => {
  it('передаёт канон источника, даты и голоса', () => {
    const prompt = buildSeriesPlanPrompt(sourceBook(), {
      volumes: 3,
      chaptersPerVolume: 3,
      sourceDigest: buildSeriesSourceDigest(sourceBook()),
    });
    expect(prompt).toContain('Виктор Громов');
    expect(prompt).toContain('period');
    expect(prompt).toContain('canonEntities');
    expect(prompt).toContain('voice');
    expect(prompt).toContain('Не переименовывай');
    expect(buildSeriesCanonDigest(sourceBook())).toContain('Виктор Громов');
  });
});

describe('канон серии', () => {
  it('просит имена, описания и голоса, не выдумывая героев', () => {
    const prompt = buildSeriesCanonPrompt([sourceBook()]);
    expect(prompt).toContain('Виктор Громов');
    expect(prompt).toContain('голос');
    expect(prompt).toContain('characters');
  });

  it('разбирает ответ API и чата', () => {
    const parsed = parseSeriesCanonSuggestion(
      JSON.stringify({
        characters: [{ name: 'Лена', description: 'Дочь.', voice: 'вопросы' }],
        locations: [{ name: 'Бункер', description: 'Штаб.' }],
        items: [],
      })
    );
    expect(parsed?.characters[0]).toEqual({
      name: 'Лена',
      description: 'Дочь.',
      voice: 'вопросы',
    });
    expect(parseSeriesCanonSuggestion('не json')).toBeNull();
  });
});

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

  it('сохраняет beat, uniqueAction и powerShift из плана тома', () => {
    const plan = parseSeriesPlan(
      JSON.stringify({
        seriesTitle: 'Цикл',
        volumes: [
          {
            title: 'Том 1',
            chapters: [
              {
                title: 'Бункер',
                beat: 'discovery',
                uniqueAction: 'вскрыл сейф',
                powerShift: 'knowledge',
                plan: 'План.',
              },
            ],
          },
          { title: 'Том 2', chapters: [{ title: 'Финал', plan: 'План.' }] },
        ],
      })
    );
    expect(plan?.volumes[0].chapters[0]).toEqual({
      title: 'Бункер',
      plan: 'План.',
      beat: 'discovery',
      uniqueAction: 'вскрыл сейф',
      powerShift: 'knowledge',
    });
  });

  it('разбирает период и канон тома', () => {
    const plan = parseSeriesPlan(JSON.stringify(PLAN));
    expect(plan?.volumes[0].period).toBe('2026–2027');
    expect(plan?.volumes[0].canonEntities?.characters?.[0]).toEqual({
      name: 'Лена Громова',
      role: 'дочь создателя',
      voice: 'вопросы, ирония',
    });
  });

  it('предупреждает о пересечении периодов и персонаже без голоса', () => {
    const warnings = seriesPlanWarnings({
      ...PLAN,
      volumes: [
        { ...PLAN.volumes[0], period: '2027–2031' },
        {
          ...PLAN.volumes[1],
          period: '2030–2032',
          canonEntities: { characters: [{ name: 'Без голоса' }] },
        },
        PLAN.volumes[2],
      ],
    });
    expect(warnings.join('\n')).toContain('пересекается');
    expect(warnings.join('\n')).toContain('Без голоса');
  });

  it('не принимает один том и мусор', () => {
    expect(parseSeriesPlan(JSON.stringify({ volumes: [PLAN.volumes[0]] }))).toBeNull();
    expect(parseSeriesPlan('не json')).toBeNull();
    expect(parseSeriesPlan('')).toBeNull();
  });
});

describe('buildSeriesVolumes', () => {
  it('продолжает арку источника без дубликата по псевдониму и без чужого номера главы', () => {
    const source = sourceBook();
    source.entities.plotLines = [
      { id: 'a', scope: 'series', seriesArcId: 'cycle', name: 'Маяк', aliases: ['Огонь'],
        status: 'in_progress', lastUpdatedByChapter: 9, description: 'Кто зажёг маяк?' },
      { id: 'b', scope: 'series', name: 'Берег', status: 'resolved', description: '' },
      { id: 'c', scope: 'book', name: 'Письмо', status: 'planned', description: '' },
    ];
    const volumes = buildSeriesVolumes(source, {
      ...PLAN, seriesArcs: [{ name: 'Огонь', description: 'Иное описание', firstVolume: 1 }],
    });
    for (const volume of volumes) {
      expect(volume.entities.plotLines).toHaveLength(1);
      const [arc] = volume.entities.plotLines;
      expect(arc.seriesArcId).toBe('cycle');
      expect(arc.id).not.toBe('a');
      expect(arc.lastUpdatedByChapter).toBeUndefined();
    }
    expect(source.entities.plotLines[0].lastUpdatedByChapter).toBe(9);
  });
  it('восстанавливает полный контур даже при сокращённом пайплайне исходника', () => {
    const source = sourceBook();
    source.pipeline = {
      ...DEFAULT_PIPELINE,
      stages: DEFAULT_PIPELINE.stages.filter(stage => ['world', 'text'].includes(stage.id))
        .map(stage => ({ ...stage, mode: 'external' as const })),
    };
    const volumes = buildSeriesVolumes(source, PLAN);
    expect(source.pipeline.stages).toHaveLength(2);
    for (const volume of volumes) {
      const stages = resolveRunStages(volume);
      expect(stages.map(stage => stage.id)).toEqual(['plan', 'text', 'critique', 'revision', 'world']);
      expect(stages.every(stage => stage.mode === 'external')).toBe(true);
    }
  });
  it('сеет арку с нужного тома, сохраняя общую идентичность и независимые статусы', () => {
    const arc = { name: 'Чужой сигнал', description: 'Кто передаёт координаты?', firstVolume: 2 };
    const plan = parseSeriesPlan(JSON.stringify({ ...PLAN, seriesArcs: [arc, arc] }))!;
    const [first, second, third] = buildSeriesVolumes(sourceBook(), plan);
    expect(first.entities.plotLines).toEqual([]);
    expect(second.entities.plotLines).toHaveLength(1);
    const line = second.entities.plotLines[0];
    expect(line.scope).toBe('series');
    expect(line.seriesArcId).toBeTruthy();
    expect(third.entities.plotLines[0].seriesArcId).toBe(line.seriesArcId);
    expect(third.entities.plotLines[0].id).not.toBe(line.id);
    line.status = 'in_progress';
    expect(third.entities.plotLines[0].status).toBe('planned');
  });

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

  it('пишет beat/uniqueAction/powerShift в карточку сцены и проверяет тип', () => {
    const volumes = buildSeriesVolumes(
      sourceBook(),
      {
        ...PLAN,
        volumes: [
          {
            ...PLAN.volumes[0],
            chapters: [
              {
                title: 'Бункер',
                beat: ' Confrontation ',
                uniqueAction: '  вскрыл   сейф  ',
                powerShift: ' POWER ',
                plan: 'План.',
              },
              {
                title: 'Голос',
                beat: 'неизвестный-бит',
                uniqueAction: '   ',
                powerShift: 'money',
                plan: 'План.',
              },
            ],
          },
          PLAN.volumes[1],
          PLAN.volumes[2],
        ],
      },
      { now: TEST_NOW }
    );
    expect(volumes[0].chapters[0].scenePlan).toEqual({
      beat: 'confrontation',
      uniqueAction: 'вскрыл сейф',
      powerShift: 'power',
    });
    // Неизвестный бит и неизвестный сдвиг не попадают в типизированную карточку.
    expect(volumes[0].chapters[1].scenePlan).toBeUndefined();
  });

  it('проносит поля разнообразия от разбора плана до карточек глав', () => {
    const parsed = parseSeriesPlan(
      JSON.stringify({
        seriesTitle: 'Цикл',
        volumes: [
          {
            title: 'Том 1',
            period: '2026–2027',
            chapters: [
              {
                title: 'Бункер',
                beat: 'discovery',
                uniqueAction: 'вскрыл сейф',
                powerShift: 'knowledge',
                plan: 'План.',
              },
              {
                title: 'Голос',
                beat: 'discovery',
                uniqueAction: 'вскрыл сейф',
                powerShift: 'trust',
                plan: 'План.',
              },
            ],
          },
          {
            title: 'Том 2',
            period: '2028–2029',
            chapters: [
              {
                title: 'Финал',
                beat: 'trial',
                uniqueAction: 'обвинил',
                powerShift: 'power',
                plan: 'План.',
              },
            ],
          },
        ],
      })
    )!;
    const volumes = buildSeriesVolumes(sourceBook(), parsed, { now: TEST_NOW });
    expect(volumes[0].chapters.map(chapter => chapter.scenePlan)).toEqual([
      { beat: 'discovery', uniqueAction: 'вскрыл сейф', powerShift: 'knowledge' },
      { beat: 'discovery', uniqueAction: 'вскрыл сейф', powerShift: 'trust' },
    ]);
    expect(seriesPlanWarnings(parsed)).toContain(
      'Том 1, глава 2: действие «вскрыл сейф» уже было в главе 1.'
    );
  });

  it('сеет канон тома и копит его для следующих томов', () => {
    const volumes = buildSeriesVolumes(sourceBook(), PLAN, { now: TEST_NOW });
    expect(volumes[0].entities.characters.map(character => character.name)).toEqual(
      expect.arrayContaining(['Виктор Громов', 'Лена Громова'])
    );
    expect(volumes[0].entities.characters.find(c => c.name === 'Лена Громова')?.voice).toContain(
      'ирония'
    );
    // Том 1 не получает героев тома 2, том 2 получает канон тома 1.
    expect(volumes[0].entities.characters.some(c => c.name === 'Вера Крылова')).toBe(false);
    expect(volumes[1].entities.characters.some(c => c.name === 'Лена Громова')).toBe(true);
    expect(volumes[1].entities.characters.some(c => c.name === 'Вера Крылова')).toBe(true);
    expect(volumes[0].seriesPeriod).toBe('2026–2027');
    expect(volumes[0].canon?.facts).toContain('Действие тома: 2026–2027.');
  });

  it('узнаёт исходного героя по полному имени из плана', () => {
    const source = sourceBook();
    source.entities.characters = [
      {
        id: 'char-arkady',
        name: 'Аркадий',
        fullName: 'Аркадий Семёнович Сомов',
        description: 'Аппаратчик.',
        status: 'active',
      },
    ];
    const volumes = buildSeriesVolumes(
      source,
      {
        ...PLAN,
        volumes: [
          {
            ...PLAN.volumes[0],
            canonEntities: {
              characters: [
                { name: 'Аркадий Семёнович Сомов', role: 'аппаратчик', voice: 'сухие формулы' },
              ],
              locations: [],
              items: [],
            },
          },
          PLAN.volumes[1],
          PLAN.volumes[2],
        ],
      },
      { now: TEST_NOW }
    );
    const matches = volumes[0].entities.characters.filter(
      character => character.name === 'Аркадий' || character.fullName === 'Аркадий Семёнович Сомов'
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].voice).toBe('сухие формулы');
  });

  it('не дублирует исходного героя, но дополняет пустой голос', () => {
    const volumes = buildSeriesVolumes(
      sourceBook(),
      {
        ...PLAN,
        volumes: [
          {
            ...PLAN.volumes[0],
            canonEntities: {
              characters: [
                { name: 'Виктор Громов', role: 'создатель', voice: 'технические фразы' },
              ],
              locations: [],
              items: [],
            },
          },
          PLAN.volumes[1],
          PLAN.volumes[2],
        ],
      },
      { now: TEST_NOW }
    );
    const gromov = volumes[0].entities.characters.filter(c => c.name === 'Виктор Громов');
    expect(gromov).toHaveLength(1);
    expect(gromov[0].voice).toBe('технические фразы');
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
  it('согласует превью и объём каждого тома при разном числе глав', () => {
    const options = { authorSheetsPerVolume: 1 };
    const volumes = buildSeriesVolumes(sourceBook(), PLAN, options);
    expect(seriesPlanStats(PLAN, options).authorSheets).toBe(3);
    for (const volume of volumes) {
      const range = volume.generationConfig!.chapterWordRange!;
      const chars = (range.min + range.max) * 3 * volume.chapters.length;
      expect(Math.abs(chars - 40000)).toBeLessThan(10);
    }
  });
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
