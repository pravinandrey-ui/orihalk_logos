import { beforeEach, describe, it, expect } from 'vitest';
import { parseGenreEnrichment, splitLandmarks } from '../genreEnrichment';
import { silenceGenreWarnings } from '../../test/silenceGenreWarnings';

// «Производственный роман» ниже — намеренно неизвестный жанр: проверяется, что
// канонизация не теряет новые имена. Предупреждение об этом здесь только шум.
beforeEach(() => {
  silenceGenreWarnings();
});

/**
 * Локальное обогащение жанров из CSV/JSON.
 *
 * Разбор — единственный путь, которым пользователь наполняет карточки жанров без
 * ИИ, поэтому проверяем и «сложные» ячейки (запятая внутри кавычек — регрессия,
 * сдвигавшая колонки), и оба формата, и отказы.
 */

describe('splitLandmarks', () => {
  it('делит ориентиры по ;, | и •', () => {
    expect(splitLandmarks('тело в первой главе; ложная развязка|разоблачение')).toEqual([
      'тело в первой главе',
      'ложная развязка',
      'разоблачение',
    ]);
  });
});

describe('parseGenreEnrichment: CSV', () => {
  it('читает описание с запятой внутри кавычек, не сдвигая колонки', () => {
    const csv = [
      'genre,description,landmarks,family',
      'Детектив,"Город, тело и тайна",тело в первой главе; ложная развязка,Криминальная проза',
    ].join('\n');

    const { items, rejected } = parseGenreEnrichment(csv);

    expect(rejected).toEqual([]);
    expect(items).toHaveLength(1);
    expect(items[0].genre).toBe('Детектив');
    expect(items[0].detail).toEqual({
      description: 'Город, тело и тайна',
      landmarks: ['тело в первой главе', 'ложная развязка'],
      family: 'Криминальная проза',
    });
  });

  it('понимает русские заголовки и колонки в другом порядке', () => {
    const csv = ['жанр,ориентиры,описание', 'Хоррор,дом; темнота,Страх из неизвестного'].join('\n');

    const { items } = parseGenreEnrichment(csv);

    expect(items[0].detail.description).toBe('Страх из неизвестного');
    expect(items[0].detail.landmarks).toEqual(['дом', 'темнота']);
  });

  it('создаёт неизвестный жанр как есть (канонизация не теряет новые имена)', () => {
    const csv = ['genre,description', 'Производственный роман,Смена на производстве'].join('\n');

    const { items } = parseGenreEnrichment(csv);

    expect(items[0].genre).toBe('Производственный роман');
  });

  it('отклоняет файл без колонки genre/жанр', () => {
    const { items, rejected } = parseGenreEnrichment('title,description\nДетектив,Тайна');

    expect(items).toEqual([]);
    expect(rejected[0]).toContain('genre');
  });

  it('отклоняет строку без описания, ориентиров и семейства', () => {
    const { items, rejected } = parseGenreEnrichment('genre,description\nДетектив,');

    expect(items).toEqual([]);
    expect(rejected[0]).toContain('пустая строка обогащения');
  });
});

describe('parseGenreEnrichment: JSON', () => {
  it('читает массив записей', () => {
    const { items } = parseGenreEnrichment(
      JSON.stringify([
        { name: 'Детектив', description: 'Расследование', landmarks: ['улика'], family: 'Проза' },
      ])
    );

    expect(items[0].genre).toBe('Детектив');
    expect(items[0].detail.landmarks).toEqual(['улика']);
  });

  it('читает словарь по жанрам и сводит синонимы канонизацией', () => {
    const { items } = parseGenreEnrichment(
      JSON.stringify({ 'Постмодерн': { description: 'Игра с формой' } })
    );

    expect(items).toHaveLength(1);
    expect(items[0].genre).toBe('Постмодернизм');
    expect(items[0].detail.description).toBe('Игра с формой');
  });

  it('сообщает о битом JSON, не падая', () => {
    const { items, rejected } = parseGenreEnrichment('{ "Детектив": ');

    expect(items).toEqual([]);
    expect(rejected[0]).toContain('Некорректный JSON');
  });
});

describe('parseGenreEnrichment: пустой ввод', () => {
  it('возвращает отказ вместо пустого результата', () => {
    expect(parseGenreEnrichment('   ').rejected).toEqual(['Пустой ввод']);
  });
});
