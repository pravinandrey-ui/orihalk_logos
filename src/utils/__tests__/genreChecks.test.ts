import { describe, expect, it } from 'vitest';
import { findGenreBriefGaps } from '../genreChecks';
import { makeBook } from '../../test/factories';
import type { CreativeBrief } from '../../types/creativeBrief';

const FULL: CreativeBrief = {
  conflict: 'Сомов ищет копию входа.',
  mechanism: 'Свет маяка показывает чужую память.',
  rules: 'Нельзя смотреть в луч дважды.',
  cost: 'Каждый взгляд забирает год жизни.',
  game: 'Смотрители торгуются годами за доступ.',
  arc: 'От бегства к принятию.',
  finale: 'Герой остаётся на маяке.',
  turningPoints: ['Погасший маяк'],
  hooks: ['Ночной стук'],
  characters: ['Сомов'],
  locations: ['Маяк'],
};

describe('findGenreBriefGaps', () => {
  it('находит жанрово важные пустые поля', () => {
    const book = makeBook({ genre: 'Фэнтези', creativeBrief: { ...FULL, mechanism: '', rules: '', cost: '' } });
    const gaps = findGenreBriefGaps(book);
    expect(gaps.map(gap => gap.field)).toEqual([
      'Механизм мира',
      'Правила и запреты',
      'Цена',
    ]);
    expect(gaps[0].message).toContain('Чудо плюс правила');
  });

  it('полный бриф и неизвестный жанр не дают замечаний', () => {
    expect(findGenreBriefGaps(makeBook({ genre: 'Фэнтези', creativeBrief: FULL }))).toEqual([]);
    expect(
      findGenreBriefGaps(makeBook({ genre: 'Неизвестный жанр', creativeBrief: { ...FULL, cost: '' } }))
    ).toEqual([]);
  });

  it('без брифа молчит', () => {
    expect(findGenreBriefGaps(makeBook({ genre: 'Фэнтези' }))).toEqual([]);
    expect(findGenreBriefGaps(null)).toEqual([]);
  });
});
