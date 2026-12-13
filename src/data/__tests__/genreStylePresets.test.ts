import { describe, it, expect } from 'vitest';
import {
  GENRE_STYLE_PRESETS,
  GENRE_STYLE_PRESET_NAMES,
  genreStylePresetForSet,
} from '../genreStylePresets';
import { GENRE_SET_IDS } from '../../agents/prompts/sets/types';
import { AuthorStylePresetSchema } from '../schemas';
import { CANONICAL_GENRES } from '../genreAliases';

/**
 * Жанровые стилевые пресеты.
 *
 * Пресет — данные, которые уезжают в книгу синтетическим профилем, поэтому
 * проверяем то, на что опирается остальной код: схема проходит, у каждого набора
 * есть ровно один пресет, имя уникально (мастер узнаёт по нему свой профиль), а
 * жанр-подсказка — канонический (иначе чип жанра в карточке не подсветится).
 */
describe('GENRE_STYLE_PRESETS', () => {
  it('по одному на каждый жанровый набор', () => {
    expect(GENRE_STYLE_PRESETS).toHaveLength(GENRE_SET_IDS.length);
    expect(GENRE_STYLE_PRESETS.map(preset => preset.setId).sort()).toEqual(
      [...GENRE_SET_IDS].sort()
    );
  });

  it('каждый проходит схему пресета', () => {
    for (const preset of GENRE_STYLE_PRESETS) {
      const result = AuthorStylePresetSchema.safeParse(preset);
      expect(result.success, `${preset.id}: ${result.success ? '' : result.error.message}`).toBe(
        true
      );
    }
  });

  it('уникальные id и имена', () => {
    const ids = GENRE_STYLE_PRESETS.map(preset => preset.id);
    const names = GENRE_STYLE_PRESETS.map(preset => preset.name);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
    expect(GENRE_STYLE_PRESET_NAMES).toEqual(names);
  });

  it('у каждого 3–5 антипаттернов и образец-пересказ', () => {
    for (const preset of GENRE_STYLE_PRESETS) {
      expect(preset.style.antiPatterns.length).toBeGreaterThanOrEqual(3);
      expect(preset.style.antiPatterns.length).toBeLessThanOrEqual(5);
      // Образец — собственный пересказ манеры, а не цитата из чужого текста.
      expect(preset.style.quoteSource).toBe('paraphrase');
      expect(preset.style.sampleQuote?.length ?? 0).toBeGreaterThan(40);
    }
  });

  it('жанр-подсказка — канонический жанр справочника', () => {
    for (const preset of GENRE_STYLE_PRESETS) {
      expect(preset.genre, `${preset.id}: нет жанра`).toBeDefined();
      expect(
        CANONICAL_GENRES,
        `${preset.id}: «${preset.genre}» не канон, чип жанра не подсветится`
      ).toContain(preset.genre);
    }
  });

  it('genreStylePresetForSet находит пресет каждого набора', () => {
    for (const setId of GENRE_SET_IDS) {
      const preset = genreStylePresetForSet(setId);
      expect(preset, `${setId}: нет пресета`).toBeDefined();
      expect(preset!.setId).toBe(setId);
    }
    expect(genreStylePresetForSet('base')).toBeUndefined();
    expect(genreStylePresetForSet('collection')).toBeUndefined();
  });
});
