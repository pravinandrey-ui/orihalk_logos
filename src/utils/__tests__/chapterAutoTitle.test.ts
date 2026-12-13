import { describe, it, expect } from 'vitest';
import {
  isDefaultChapterTitle,
  pickChapterTitle,
  planTitle,
  proseTitle,
} from '../chapterAutoTitle';

describe('isDefaultChapterTitle', () => {
  it('узнаёт заглушку «Глава N»', () => {
    expect(isDefaultChapterTitle('Глава 4')).toBe(true);
    expect(isDefaultChapterTitle('Глава 12 ')).toBe(true);
    expect(isDefaultChapterTitle('глава 3')).toBe(true);
  });

  it('считает заглушкой пустое название и «Без названия»', () => {
    expect(isDefaultChapterTitle('')).toBe(true);
    expect(isDefaultChapterTitle(null)).toBe(true);
    expect(isDefaultChapterTitle('Без названия')).toBe(true);
  });

  it('не трогает живое авторское название', () => {
    expect(isDefaultChapterTitle('Тихий маяк')).toBe(false);
    expect(isDefaultChapterTitle('Глава о маяке')).toBe(false);
  });
});

describe('planTitle', () => {
  it('читает НАЗВАНИЕ из плана', () => {
    expect(planTitle('НАЗВАНИЕ: Тихий маяк\n1. ЦЕЛЬ\nПобег.')).toBe('Тихий маяк');
    expect(planTitle('  [НАЗВАНИЕ]: Смотритель')).toBe('Смотритель');
  });

  it('возвращает пусто, если названия в плане нет', () => {
    expect(planTitle('1. ЦЕЛЬ\nПобег.')).toBe('');
    expect(planTitle('')).toBe('');
  });
});

describe('proseTitle', () => {
  it('берёт первую фразу без завершающей точки', () => {
    expect(proseTitle('Маяк погас в полночь. Смотритель спал.')).toBe('Маяк погас в полночь');
  });

  it('снимает авторскую разметку', () => {
    expect(proseTitle('*Тихо* в **порту**, и __никого__ нет.')).toBe('Тихо в порту, и никого нет');
  });

  it('обрезает длинную фразу по границе слова', () => {
    const long = `${'слово '.repeat(30)}конец.`;
    const title = proseTitle(long);
    expect(title.length).toBeLessThanOrEqual(72);
    expect(title.endsWith('слово')).toBe(true);
  });

  it('возвращает пусто для пустого текста', () => {
    expect(proseTitle('')).toBe('');
    expect(proseTitle('   \n\n')).toBe('');
  });
});

describe('pickChapterTitle', () => {
  it('приоритет: название модели', () => {
    const title = pickChapterTitle({
      suggested: 'Последний рейс',
      plan: 'НАЗВАНИЕ: Из плана',
      prose: 'Текст первый.',
      number: 4,
    });

    expect(title).toBe('Последний рейс');
  });

  it('без предложения модели берёт название из плана', () => {
    expect(
      pickChapterTitle({ suggested: '', plan: 'НАЗВАНИЕ: Из плана', prose: 'Текст.' })
    ).toBe('Из плана');
  });

  it('без плана берёт первую фразу текста', () => {
    expect(pickChapterTitle({ prose: 'Маяк погас в полночь. Смотритель спал.' })).toBe(
      'Маяк погас в полночь'
    );
  });

  it('не берёт заглушку из модели', () => {
    expect(pickChapterTitle({ suggested: 'Глава 4', prose: 'Маяк погас.' })).toBe('Маяк погас');
  });

  it('возвращает пусто, когда источников нет', () => {
    expect(pickChapterTitle({ number: 4 })).toBe('');
  });
});
