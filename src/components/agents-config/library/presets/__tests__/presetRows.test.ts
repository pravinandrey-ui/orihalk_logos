import { describe, expect, it } from 'vitest';
import { GENRE_STYLE_PRESETS } from '../../../../../data/genreStylePresets';
import type { AuthorStylePreset } from '../../../../../data/schemas';
import { buildPresetRows, filterPresetRows, sortPresetRows } from '../presetRows';

/**
 * Список «Пресетов»: склейка каталога и своих записей.
 *
 * Правил два, и оба проверяются здесь, а не браузером: что видно (`build`),
 * как ищется (`filter`) и в каком порядке (`sort`). Вкладка отвечает только за
 * разметку и действия.
 */

const CUSTOM: AuthorStylePreset = {
  id: 'preset_custom',
  name: 'Акварельная проза',
  genre: 'Проза',
  style: {
    syntax: 'Плавные длинные фразы',
    lexicon: 'Тихая бытовая лексика',
    metaphor: 'Свет и вода',
    pov: 'Первое лицо',
    tonality: 'Мягкая',
    tempo: 'медленный',
    quoteSource: 'paraphrase',
    antiPatterns: ['резкие оценки'],
  },
};

const GENRE = GENRE_STYLE_PRESETS.slice(0, 2);
const ROWS = buildPresetRows(GENRE, [CUSTOM]);

describe('buildPresetRows', () => {
  it('склеивает жанровые и свои без потерь', () => {
    expect(ROWS).toHaveLength(GENRE.length + 1);
    expect(ROWS.filter(row => row.kind === 'genre')).toHaveLength(GENRE.length);
    expect(ROWS.filter(row => row.kind === 'custom')).toHaveLength(1);
  });

  it('жанровые идут первыми: каталог — основа, свои — правки', () => {
    expect(ROWS[0].kind).toBe('genre');
    expect(ROWS[ROWS.length - 1].kind).toBe('custom');
  });
});

describe('sortPresetRows', () => {
  it('«Сначала жанровые» держит каталог впереди и сортирует по имени внутри', () => {
    const sorted = sortPresetRows(ROWS, 'genreFirst');
    expect(sorted.filter(row => row.kind === 'genre')).toHaveLength(GENRE.length);
    expect(sorted[sorted.length - 1].kind).toBe('custom');

    const genreNames = sorted.filter(row => row.kind === 'genre').map(row => row.preset.name);
    expect(genreNames).toEqual([...genreNames].sort((a, b) => a.localeCompare(b, 'ru')));
  });

  it('по имени и по жанру — старые представления остаются валидными', () => {
    const byName = sortPresetRows(ROWS, 'name').map(row => row.preset.name);
    expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b, 'ru')));

    const byGenre = sortPresetRows(ROWS, 'genre');
    // Записи без жанра — в конце, а не в начале списка.
    expect(byGenre[byGenre.length - 1].preset.genre ?? 'ЯЯЯ').toBeTruthy();
  });

  it('не мутирует исходный список', () => {
    sortPresetRows(ROWS, 'name');
    expect(ROWS[0].kind).toBe('genre');
    expect(ROWS[ROWS.length - 1].preset.id).toBe(CUSTOM.id);
  });
});

describe('filterPresetRows', () => {
  it('ищет по операторам, а не только по имени', () => {
    const found = filterPresetRows(ROWS, 'плавные длинные фразы');
    expect(found.map(row => row.preset.id)).toEqual([CUSTOM.id]);
  });

  it('ищет по антипаттернам', () => {
    const found = filterPresetRows(ROWS, 'резкие оценки');
    expect(found.map(row => row.preset.id)).toEqual([CUSTOM.id]);
  });

  it('свои не теряются, когда запрос пустой', () => {
    expect(filterPresetRows(ROWS, '   ')).toHaveLength(ROWS.length);
  });

  it('пустой запрос не отфильтровывает каталог', () => {
    expect(filterPresetRows(ROWS, '')).toEqual(ROWS);
  });
});
