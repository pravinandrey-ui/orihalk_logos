import { describe, expect, it } from 'vitest';
import { makeBook } from '../../test/factories/book';
import {
  buildQualityProfileBlock,
  resolveQualityProfile,
  toProseQualityOptions,
} from '../qualityProfile';

describe('resolveQualityProfile', () => {
  it('берёт стартовый профиль жанра', () => {
    const profile = resolveQualityProfile(makeBook({ genre: 'Городское фэнтези' }));
    expect(profile.primaryGenre).toBe('Городское фэнтези');
    expect(profile.similesPer1000Words).toBe(11);
    expect(profile.abstractSensory).toBe('warn');
  });

  it('для детектива запрещает сенсорные абстракции и даёт P0', () => {
    const profile = resolveQualityProfile(makeBook({ genre: 'Детектив' }));
    expect(profile.abstractSensory).toBe('ban');
    expect(toProseQualityOptions(profile).abstractSensorySeverity).toBe('P0');
  });

  it('строгая гуманизация ужесточает профиль', () => {
    const profile = resolveQualityProfile(
      makeBook({ genre: 'Городское фэнтези', humanizationLevel: 'strict' })
    );
    expect(profile.abstractSensory).toBe('ban');
    expect(profile.similesPer1000Words).toBeLessThan(11);
  });

  it('авторское переопределение книги побеждает жанр', () => {
    const profile = resolveQualityProfile(
      makeBook({
        genre: 'Детектив',
        canon: { quality: { abstractSensory: 'allow', similesPer1000Words: 20 } },
      })
    );
    expect(profile.abstractSensory).toBe('allow');
    expect(profile.similesPer1000Words).toBe(20);
    expect(toProseQualityOptions(profile).abstractSensorySeverity).toBe('off');
  });
});

describe('buildQualityProfileBlock', () => {
  it('даёт бюджет и отрицательный пример для городского фэнтези', () => {
    const block = buildQualityProfileBlock(resolveQualityProfile(makeBook({ genre: 'Городское фэнтези' })));
    expect(block).toContain('Сравнений: не больше 11');
    expect(block).toContain('запахом усталости');
    expect(block).toContain('мокрой тряпкой');
  });
});
