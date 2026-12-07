import { beforeEach, describe, it, expect } from 'vitest';
import { silenceGenreWarnings } from '../../../../test/silenceGenreWarnings';
import { applyGenreBulkAction, toggleAll } from '../bulkActions';
import type { GenreRow } from '../types';
import { EMPTY_OVERLAY, type LibraryOverlay } from '../../../../utils/catalogOverlay';

/**
 * Массовые операции Библиотеки — чистые функции над оверлеем.
 *
 * Каталога авторов больше нет: массовые операции есть только у жанров. Скрытие
 * работает для любой записи, удаление — только для своих, полка «Популярные» не
 * помнит удалённый жанр.
 */

// «Свой жанр» в полке «Популярные» — намеренно неканоническое имя пользователя:
// `canonicalizeGenres` честно предупреждает о нём, и это не предмет кейса.
beforeEach(() => {
  silenceGenreWarnings();
});

function overlay(patch: Partial<LibraryOverlay> = {}): LibraryOverlay {
  return { ...EMPTY_OVERLAY, ...patch };
}

const genreRows: GenreRow[] = [
  { name: 'Детектив', custom: false, hidden: false, popular: false, hasDetails: false },
  { name: 'Свой жанр', custom: true, hidden: false, popular: false, hasDetails: true },
];

describe('applyGenreBulkAction', () => {
  it('кладёт выбранные жанры в полку «Популярные» поверх встроенной полки', () => {
    const outcome = applyGenreBulkAction(
      overlay(),
      genreRows,
      ['Детектив'],
      { kind: 'popular', popular: true },
      ['Хоррор']
    );

    expect(outcome.changed).toBe(1);
    expect(outcome.overlay.popularGenres).toEqual(['Хоррор', 'Детектив']);
  });

  it('убирает жанр из полки, сохраняя остальные', () => {
    const base = overlay({ popularGenres: ['Детектив', 'Свой жанр'] });

    const outcome = applyGenreBulkAction(base, genreRows, ['Детектив'], {
      kind: 'popular',
      popular: false,
    });

    expect(outcome.changed).toBe(1);
    expect(outcome.overlay.popularGenres).toEqual(['Свой жанр']);
  });

  it('скрывает жанры и удаляет свои вместе с их метаданными', () => {
    const hidden = applyGenreBulkAction(overlay(), genreRows, ['Свой жанр'], { kind: 'hide' });
    expect(hidden.overlay.hiddenGenres).toEqual(['Свой жанр']);

    const base = overlay({
      customGenres: ['Свой жанр'],
      hiddenGenres: ['Свой жанр'],
      genreDetails: { 'Свой жанр': { description: 'Описание' }, Детектив: { description: 'Тайна' } },
    });

    const removed = applyGenreBulkAction(base, genreRows, ['Свой жанр'], { kind: 'remove' });

    expect(removed.changed).toBe(1);
    expect(removed.overlay.customGenres).toEqual([]);
    expect(removed.overlay.hiddenGenres).toEqual([]);
    expect(removed.overlay.genreDetails).toEqual({ Детектив: { description: 'Тайна' } });
  });

  it('снимает удалённый жанр со своей полки «Популярные», не создавая пустую', () => {
    const base = overlay({
      customGenres: ['Свой жанр'],
      popularGenres: ['Свой жанр', 'Детектив'],
    });

    const removed = applyGenreBulkAction(base, genreRows, ['Свой жанр'], { kind: 'remove' });
    expect(removed.overlay.popularGenres).toEqual(['Детектив']);

    // Полки нет (`null`) — удаление не превращает её в пустой массив.
    const noShelf = applyGenreBulkAction(
      overlay({ customGenres: ['Свой жанр'] }),
      genreRows,
      ['Свой жанр'],
      { kind: 'remove' }
    );
    expect(noShelf.overlay.popularGenres).toBeNull();
  });
});

describe('toggleAll', () => {
  it('отмечает и снимает весь список', () => {
    const selected = toggleAll(new Set(['Детектив']), ['Детектив', 'Хоррор'], true);
    expect(Array.from(selected).sort()).toEqual(['Детектив', 'Хоррор'].sort());

    expect(Array.from(toggleAll(selected, ['Детектив', 'Хоррор'], false))).toEqual([]);
  });
});
