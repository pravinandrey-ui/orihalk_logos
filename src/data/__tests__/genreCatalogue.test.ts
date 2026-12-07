import { describe, expect, it } from 'vitest';
import { CANONICAL_GENRES } from '../genreAliases';
import { GENRE_REFERENCE } from '../genreReference';
import { getAllGenres, getEffectiveGenres, getPopularGenres, POPULAR_GENRES } from '../genreCatalogue';
import { EMPTY_OVERLAY } from '../../utils/catalogOverlay';

/**
 * Список жанров и полка «Популярные» после отказа от каталога авторов.
 *
 * Жанры больше не собираются из профилей авторов, поэтому единственный носитель
 * канона — `GENRE_ALIASES`, а «популярность» — явный список. Тест держит два
 * инварианта, которые раньше проверял тест каталога: чип без канона/справочника
 * был бы «мёртвым», а оверлей не должен ломать согласованность списка.
 */
describe('genreCatalogue', () => {
  it('отдаёт каноны как есть', () => {
    expect(getAllGenres()).toEqual([...CANONICAL_GENRES]);
  });

  it('полка «Популярные» — 15 живых канонов без повторов', () => {
    expect(POPULAR_GENRES).toHaveLength(15);
    expect(new Set(POPULAR_GENRES).size).toBe(POPULAR_GENRES.length);
    for (const genre of POPULAR_GENRES) {
      expect(CANONICAL_GENRES).toContain(genre);
      // Чип без карточки в справочнике нечего показать в панели описания.
      expect(GENRE_REFERENCE[genre]).toBeTruthy();
    }
  });

  it('эффективный список добавляет свои жанры и убирает скрытые', () => {
    const overlay = {
      ...EMPTY_OVERLAY,
      customGenres: ['Свой жанр'],
      hiddenGenres: ['Детектив'],
    };
    const genres = getEffectiveGenres(overlay);
    expect(genres).toContain('Свой жанр');
    expect(genres).not.toContain('Детектив');
  });

  it('полка уважает переопределение и скрытия, а `null` — не пустая полка', () => {
    expect(getPopularGenres(EMPTY_OVERLAY)).toEqual(POPULAR_GENRES);
    const custom = { ...EMPTY_OVERLAY, popularGenres: ['Мистика', 'Детектив'], hiddenGenres: ['Детектив'] };
    expect(getPopularGenres(custom)).toEqual(['Мистика']);
  });
});
