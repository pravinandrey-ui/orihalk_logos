import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  buildGenreResolver,
  getEffectiveGenreInfo,
  hasGenreDetails,
  mergeGenreInfo,
} from '../genreOverlay';
import { getGenreInfo } from '../../data/genreReference';
import { EMPTY_OVERLAY, type LibraryOverlay } from '../catalogOverlay';
import { useLibraryStore } from '../../stores/useLibraryStore';
import { stubWebStorage } from '../../test/helpers/storage';

const overlayWith = (genreDetails: LibraryOverlay['genreDetails']): LibraryOverlay => ({
  ...EMPTY_OVERLAY,
  genreDetails,
});

beforeEach(() => {
  stubWebStorage();
  useLibraryStore.setState({ overlay: { ...EMPTY_OVERLAY, genreDetails: {} } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mergeGenreInfo', () => {
  it('без оверлея отдаёт справочную запись как есть', () => {
    expect(mergeGenreInfo('Нуар', EMPTY_OVERLAY)).toEqual(getGenreInfo('Нуар'));
  });

  it('неизвестный жанр без метаданных остаётся null', () => {
    expect(mergeGenreInfo('Такого жанра нет', EMPTY_OVERLAY)).toBeNull();
  });

  it('обогащение оверлея перекрывает справочник, сохраняя остальное', () => {
    const base = getGenreInfo('Нуар')!;
    const merged = mergeGenreInfo(
      'Нуар',
      overlayWith({ Нуар: { description: 'Своё описание', landmarks: ['Ориентир'] } })
    )!;

    expect(merged.description).toBe('Своё описание');
    expect(merged.landmarks).toEqual(['Ориентир']);
    // Незаполненные поля берутся из справочника — обогащение не «обнуляет» запись.
    expect(merged.family).toBe(base.family);
    expect(merged.aliases).toEqual(base.aliases);
    expect(merged.source).toBe(base.source);
  });

  it('частичное обогащение не теряет ориентиры справочника', () => {
    const base = getGenreInfo('Нуар')!;
    const merged = mergeGenreInfo('Нуар', overlayWith({ Нуар: { family: 'Криминал' } }))!;

    expect(merged.family).toBe('Криминал');
    expect(merged.landmarks).toEqual(base.landmarks);
  });

  it('свой жанр с метаданными получает синтетическую запись source: custom', () => {
    const merged = mergeGenreInfo(
      'Тестовый жанр',
      overlayWith({ 'Тестовый жанр': { description: 'Выдуманный жанр', family: 'Прочее' } })
    )!;

    expect(merged).toMatchObject({
      name: 'Тестовый жанр',
      description: 'Выдуманный жанр',
      family: 'Прочее',
      aliases: [],
      source: 'custom',
    });
  });

  it('без метаданных свой жанр в резолвер не попадает', () => {
    expect(mergeGenreInfo('Тестовый жанр', EMPTY_OVERLAY)).toBeNull();
  });
});

describe('резолвер и его потребители', () => {
  it('buildGenreResolver замыкает оверлей', () => {
    const resolve = buildGenreResolver(overlayWith({ Нуар: { description: 'Из оверлея' } }));

    expect(resolve('Нуар')?.description).toBe('Из оверлея');
    expect(resolve('Неизвестный')).toBeNull();
  });

  it('hasGenreDetails отвечает про правки жанра', () => {
    const overlay = overlayWith({ Нуар: { description: 'X' } });

    expect(hasGenreDetails('Нуар', overlay)).toBe(true);
    expect(hasGenreDetails('Детектив', overlay)).toBe(false);
  });

  it('getEffectiveGenreInfo читает текущий оверлей стора', () => {
    expect(getEffectiveGenreInfo('Нуар')?.description).toBe(getGenreInfo('Нуар')!.description);

    useLibraryStore.setState({
      overlay: overlayWith({ Нуар: { description: 'Обогащено в Библиотеке' } }),
    });

    expect(getEffectiveGenreInfo('Нуар')?.description).toBe('Обогащено в Библиотеке');
  });
});
