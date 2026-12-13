import { describe, it, expect } from 'vitest';
import {
  buildBriefSeed,
  mergeBriefSeedPlotLines,
  splitNameAndDescription,
} from '../briefSeed';
import { CreativeBrief } from '../../types/creativeBrief';

const BRIEF: CreativeBrief = {
  conflict: 'Герой предаёт друга ради города.',
  arc: 'От циника к защитнику.',
  finale: 'Герой признаёт вину и остаётся жив.',
  turningPoints: ['Раскрытие предательства наставника.', 'Пожар в порту.'],
  hooks: ['Погоня по крышам.', 'Письмо без подписи.'],
  characters: ['Ирис', 'Виктор'],
  locations: ['Порт Кальвейн'],
  parsedAt: 1,
};

describe('buildBriefSeed', () => {
  it('строит главы из крючков, поворотов и финала', () => {
    const seed = buildBriefSeed(BRIEF);

    expect(seed.chapters.map(c => c.plan)).toEqual([
      'Погоня по крышам.',
      'Письмо без подписи.',
      'Раскрытие предательства наставника.',
      'Пожар в порту.',
      'Герой признаёт вину и остаётся жив.',
    ]);
    // Заголовок — короткая первая фраза события.
    expect(seed.chapters[0].title).toBe('Погоня по крышам');
    expect(seed.chapters[4].title).toBe('Герой признаёт вину и остаётся жив');
  });

  it('делает финал последней главой и обрезает лишнее до targetChapterCount', () => {
    const seed = buildBriefSeed(BRIEF, 3);

    expect(seed.chapters).toHaveLength(3);
    expect(seed.chapters[2].plan).toBe(BRIEF.finale);
  });

  it('добирает нейтральные болванки до targetChapterCount, финал остаётся последним', () => {
    const seed = buildBriefSeed(BRIEF, 8);

    expect(seed.chapters).toHaveLength(8);
    expect(seed.chapters[7].plan).toBe(BRIEF.finale);
    expect(seed.chapters[4].title).toBe('Глава 5');
    expect(seed.chapters[4].plan).toContain('Болванка');
  });

  it('без событий строит одну главу из конфликта и арки', () => {
    const seed = buildBriefSeed({ conflict: 'Месть за отца.', arc: 'От страха к смелости.' });

    expect(seed.chapters).toHaveLength(1);
    expect(seed.chapters[0].plan).toBe('Месть за отца.\n\nОт страха к смелости.');
  });

  it('строит сюжетные линии из конфликта, арки и финала', () => {
    const seed = buildBriefSeed(BRIEF);

    expect(seed.plotLines.map(p => p.name)).toEqual([
      'Главный конфликт',
      'Арка героя',
      'Финал и развязка',
    ]);
    expect(seed.plotLines[0].description).toBe(BRIEF.conflict);
  });

  it('переносит персонажей и локации, первому персонажу даёт арку в описание', () => {
    const seed = buildBriefSeed(BRIEF);

    expect(seed.characters).toEqual([
      { name: 'Ирис', description: BRIEF.arc },
      { name: 'Виктор', description: '' },
    ]);
    expect(seed.locations).toEqual([{ name: 'Порт Кальвейн', description: '' }]);
  });

  it('использует механизм, цену и игру, когда нет крючков и поворотов', () => {
    const seed = buildBriefSeed({
      mechanism: 'Город платит временем за память.',
      cost: 'Каждый платит часами жизни.',
      game: 'Торг за чужие воспоминания.',
      rules: 'Нельзя вернуть чужое воспоминание.',
    });

    expect(seed.chapters).toHaveLength(1);
    expect(seed.chapters[0].plan).toContain('Город платит временем');
    expect(seed.chapters[0].plan).toContain('часами жизни');
    expect(seed.chapters[0].plan).toContain('Торг за чужие воспоминания');
    expect(seed.plotLines.map(p => p.name)).toEqual(['Правила мира', 'Игра']);
  });

  it('сохраняет линии «Правила мира» и «Игра» в уточнённом сиде', () => {
    const fallback = buildBriefSeed({
      rules: 'Нельзя вернуть чужое воспоминание.',
      game: 'Торг за воспоминания.',
    });
    const refined = {
      chapters: [{ title: 'Глава 1', plan: 'Сцена.' }],
      plotLines: [{ name: 'Главный конфликт', description: 'Месть.' }],
      characters: [],
      locations: [],
    };

    const merged = mergeBriefSeedPlotLines(refined, fallback);
    expect(merged.plotLines.map(line => line.name)).toEqual([
      'Главный конфликт',
      'Правила мира',
      'Игра',
    ]);
  });

  it('возвращает пустой сид для пустого брифа', () => {
    const empty = { chapters: [], plotLines: [], characters: [], locations: [] };
    expect(buildBriefSeed(null)).toEqual(empty);
    expect(buildBriefSeed({})).toEqual(empty);
    expect(buildBriefSeed(undefined)).toEqual(empty);
  });

  it('делит «Имя — описание» у персонажей и локаций', () => {
    const seed = buildBriefSeed({
      arc: 'От страха к смелости.',
      characters: ['Иван — протагонист, который боится воды', 'Мария (наставница)', 'Безымянный'],
      locations: ['Порт Кальвейн — туманная гавань', 'Собор на холме'],
    });

    expect(seed.characters).toEqual([
      { name: 'Иван', description: 'протагонист, который боится воды' },
      { name: 'Мария', description: 'наставница' },
      { name: 'Безымянный', description: '' },
    ]);
    expect(seed.locations).toEqual([
      { name: 'Порт Кальвейн', description: 'туманная гавань' },
      { name: 'Собор на холме', description: '' },
    ]);
  });

  it('оставляет исходную строку, если разделителя нет или имя с дефисом', () => {
    expect(splitNameAndDescription('Виктор-наставник')).toEqual({
      name: 'Виктор-наставник',
      description: '',
    });
    expect(splitNameAndDescription('  Порт   Кальвейн ')).toEqual({
      name: 'Порт Кальвейн',
      description: '',
    });
    expect(splitNameAndDescription('')).toEqual({ name: '', description: '' });
  });

  it('берёт арку в описание только у первого персонажа без своей роли', () => {
    const seed = buildBriefSeed({
      arc: 'От циника к защитнику.',
      characters: ['Ирис', 'Виктор — предатель'],
    });

    expect(seed.characters).toEqual([
      { name: 'Ирис', description: 'От циника к защитнику.' },
      { name: 'Виктор', description: 'предатель' },
    ]);
  });
});
