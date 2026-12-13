import { describe, expect, it } from 'vitest';
import { CANONICAL_GENRES } from '../genreAliases';
import { getGenreCraftProfile, getGenreCraftProfileForBook, listGenreCraftProfiles } from '../genreCraft';

describe('жанровые профили ремесла', () => {
  it('каждый профиль привязан к канону и заполнен', () => {
    const profiles = listGenreCraftProfiles();
    expect(profiles.length).toBeGreaterThanOrEqual(9);
    for (const profile of profiles) {
      expect(CANONICAL_GENRES, profile.genre).toContain(profile.genre);
      expect(profile.promise.trim().length, profile.genre).toBeGreaterThan(0);
      expect(profile.beats.length, profile.genre).toBeGreaterThan(0);
      expect(profile.pitfalls.length, profile.genre).toBeGreaterThan(0);
      expect(profile.checks.length, profile.genre).toBeGreaterThan(0);
      expect(profile.promptGuidance.trim().length, profile.genre).toBeGreaterThan(0);
      expect(profile.briefFocus.length, profile.genre).toBeGreaterThan(0);
    }
  });

  it('жанры уникальны', () => {
    const genres = listGenreCraftProfiles().map(profile => profile.genre);
    expect(new Set(genres).size).toBe(genres.length);
  });

  it('находит профиль по канону и синониму', () => {
    expect(getGenreCraftProfile('Детектив')?.promise).toContain('Честная загадка');
    expect(getGenreCraftProfile('ужасы')?.genre).toBe('Хоррор');
    expect(getGenreCraftProfile('любовный роман')?.genre).toBe('Любовный роман');
    expect(getGenreCraftProfile('неизвестный жанр')).toBeUndefined();
  });

  it('находит профиль в склейке жанров и поджанре', () => {
    expect(getGenreCraftProfileForBook('Фэнтези, Детектив')?.genre).toBe('Фэнтези');
    expect(getGenreCraftProfileForBook('Эпическое фэнтези')?.genre).toBe('Фэнтези');
    expect(getGenreCraftProfileForBook('романтическое фэнтези')?.genre).toBe('Фэнтези');
    expect(getGenreCraftProfileForBook('неизвестный жанр')).toBeUndefined();
  });

  it('в одном токене первый упомянутый жанр важнее порядка профилей', () => {
    expect(getGenreCraftProfileForBook('Научная фантастика и фэнтези')?.genre).toBe(
      'Научная фантастика'
    );
    expect(getGenreCraftProfileForBook('Фэнтези-детектив')?.genre).toBe('Фэнтези');
  });

  it('у каждого профиля есть источник', () => {
    for (const profile of listGenreCraftProfiles()) {
      expect(profile.sources.length, profile.genre).toBeGreaterThan(0);
      for (const source of profile.sources) expect(source).toMatch(/^https:\/\//);
    }
  });
});
