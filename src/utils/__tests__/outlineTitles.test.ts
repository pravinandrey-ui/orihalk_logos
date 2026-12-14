import { describe, it, expect } from 'vitest';
import { describeOutlineTitles, fitOutlineToCount } from '../outlineTitles';

/**
 * Названия глав из «Архитектора книги»: ровно столько, сколько запланировано.
 *
 * Модель может вернуть меньше названий или больше — книга в любом случае
 * появляется с плановым числом глав, а расхождение объясняется одной строкой,
 * а не ошибкой.
 */
describe('fitOutlineToCount', () => {
  it('досоздаёт номерные главы до планового числа', () => {
    const outline = Array.from({ length: 8 }, (_, index) => ({
      title: `Название ${index + 1}`,
      plan: `План ${index + 1}`,
    }));

    const fitted = fitOutlineToCount(outline, 12);

    expect(fitted.outline).toHaveLength(12);
    expect(fitted.fromModel).toBe(8);
    expect(fitted.outline[7].title).toBe('Название 8');
    expect(fitted.outline[8]).toEqual({ title: 'Глава 9', plan: '' });
    expect(fitted.outline[11].title).toBe('Глава 12');
  });

  it('обрезает лишние главы', () => {
    const outline = Array.from({ length: 15 }, (_, index) => ({
      title: `Название ${index + 1}`,
      plan: '',
    }));

    const fitted = fitOutlineToCount(outline, 12);

    expect(fitted.outline).toHaveLength(12);
    expect(fitted.outline[11].title).toBe('Название 12');
    expect(fitted.fromModel).toBe(12);
  });

  it('пустые названия заменяет на «Глава N»', () => {
    const fitted = fitOutlineToCount(
      [
        { title: '  ', plan: 'План' },
        { title: 'Нормальное название', plan: '' },
      ],
      2
    );

    expect(fitted.outline[0]).toEqual({ title: 'Глава 1', plan: 'План' });
    expect(fitted.outline[1].title).toBe('Нормальное название');
    expect(fitted.fromModel).toBe(1);
  });

  it('пустой ответ модели даёт номерной каркас', () => {
    const fitted = fitOutlineToCount([], 3);

    expect(fitted.outline.map(chapter => chapter.title)).toEqual([
      'Глава 1',
      'Глава 2',
      'Глава 3',
    ]);
    expect(fitted.fromModel).toBe(0);
  });

  it('нулевое число глав не превращается в пустую книгу', () => {
    expect(fitOutlineToCount([], 0).outline).toHaveLength(1);
  });
});

describe('describeOutlineTitles', () => {
  it('объясняет нехватку названий, а не молчит', () => {
    const fitted = fitOutlineToCount(
      Array.from({ length: 8 }, (_, index) => ({ title: `Название ${index + 1}`, plan: '' })),
      12
    );

    expect(describeOutlineTitles(fitted, 12)).toBe(
      'Названий от модели: 8 из 12 — остальные пронумерованы'
    );
  });

  it('молчит, когда названий хватает', () => {
    const fitted = fitOutlineToCount(
      Array.from({ length: 12 }, (_, index) => ({ title: `Название ${index + 1}`, plan: '' })),
      12
    );

    expect(describeOutlineTitles(fitted, 12)).toBeNull();
  });
});

describe('контракт сцены в структуре', () => {
  it('сохраняет карточку сцены при подгонке числа глав', () => {
    const fitted = fitOutlineToCount(
      [
        { title: 'Приезд', plan: 'План', scenePlan: { beat: 'discovery', uniqueAction: 'открывает ставню' } },
        { title: '', plan: '' },
      ],
      2
    );
    expect(fitted.outline[0].scenePlan).toEqual({ beat: 'discovery', uniqueAction: 'открывает ставню' });
    expect(fitted.outline[1].scenePlan).toBeUndefined();
  });
});
