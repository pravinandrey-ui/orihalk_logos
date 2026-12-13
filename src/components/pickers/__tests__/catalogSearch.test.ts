import { describe, expect, it } from 'vitest';
import { groupByFamily, matchesCatalogQuery } from '../catalogSearch';

/**
 * Поиск и группировка каталога. Правило одно на все пикеры, поэтому проверяется
 * отдельно от разметки: пустой запрос, совпадение по описанию и по синониму,
 * фолбэк «Свои» последней группой.
 */
describe('matchesCatalogQuery', () => {
  it('пустой запрос совпадает со всем', () => {
    expect(matchesCatalogQuery(['Мистика'], '')).toBe(true);
    expect(matchesCatalogQuery(['Мистика'], '   ')).toBe(true);
  });

  it('ищет по описанию и синониму, а не только по имени', () => {
    const fields = ['Мистика', 'Истории о необъяснимом', 'ужас', 'хоррор'];
    expect(matchesCatalogQuery(fields, 'необъясним')).toBe(true);
    expect(matchesCatalogQuery(fields, 'хоррор')).toBe(true);
    expect(matchesCatalogQuery(fields, 'детектив')).toBe(false);
  });

  it('не падает на пустых полях', () => {
    expect(matchesCatalogQuery([null, undefined, 'Нуар'], 'нуар')).toBe(true);
  });
});

describe('groupByFamily', () => {
  const items = [
    { id: 'a', label: 'Хоррор', family: 'Напряжение' },
    { id: 'b', label: 'Свой жанр' },
    { id: 'c', label: 'Детектив', family: 'Загадка' },
  ];

  it('порядок известных семейств задаёт вызывающий, «Свои» — последние', () => {
    const groups = groupByFamily(items, item => 'family' in item ? item.family : undefined, [
      'Загадка',
      'Напряжение',
    ], 'Свои жанры');

    expect(groups.map(group => group.label)).toEqual(['Загадка', 'Напряжение', 'Свои жанры']);
    expect(groups[2].items.map(item => item.label)).toEqual(['Свой жанр']);
  });

  it('незнакомое семейство не теряется и встаёт перед «Своими»', () => {
    const groups = groupByFamily(
      [...items, { id: 'd', label: 'Космоопера', family: 'Новое' }],
      item => 'family' in item ? item.family : undefined,
      ['Загадка'],
      'Свои жанры'
    );
    const labels = groups.map(group => group.label);
    expect(labels[labels.length - 1]).toBe('Свои жанры');
    expect(labels).toContain('Новое');
  });
});
