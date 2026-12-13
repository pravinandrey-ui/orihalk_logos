import { describe, it, expect } from 'vitest';
import { buildNameMatcher, isWordChar } from '../ahoCorasick';

const names = (...values: string[]) => buildNameMatcher(values);

describe('isWordChar', () => {
  it('буква или цифра — не граница слова', () => {
    expect(isWordChar('а')).toBe(true);
    expect(isWordChar('A')).toBe(true);
    expect(isWordChar('7')).toBe(true);
    expect(isWordChar('ё')).toBe(true);
    expect(isWordChar(' ')).toBe(false);
    expect(isWordChar('(')).toBe(false);
    expect(isWordChar('')).toBe(false);
  });
});

describe('buildNameMatcher', () => {
  it('находит имя по границам слова, но не внутри другого слова', () => {
    const matcher = names('Иван');
    expect(matcher.find('(Иван) вошёл').has('иван')).toBe(true);
    expect(matcher.find('Ивановский район').has('иван')).toBe(false);
    expect(matcher.find('иван, и снова ИВАН').has('иван')).toBe(true);
  });

  it('различает префиксные имена: короткое не находится внутри длинного', () => {
    const matcher = names('Иван', 'Иван Иванович');
    expect(matcher.find('Пришёл Иван Иванович.').has('иван иванович')).toBe(true);
    expect(matcher.find('Пришёл Иван Иванович.').has('иван')).toBe(false);
    expect(matcher.find('Пришёл Иван.').has('иван')).toBe(true);
  });

  it('находит многословные имена с пунктуацией и ё', () => {
    const matcher = names('Маяк Свободы', 'Пётр');
    const found = matcher.find('У «Маяка Свободы» (Пётр) ждал.');
    expect(found.has('маяк свободы')).toBe(true);
    expect(found.has('пётр')).toBe(true);
  });

  it('игнорирует имена короче двух символов', () => {
    const matcher = names('Я', 'А');
    expect(matcher.names).toEqual([]);
    expect(matcher.find('Я и А').size).toBe(0);
  });

  it('возвращает все совпадения в том числе однофамильцев', () => {
    const matcher = names('Соколов', 'Пётр Соколов');
    const found = matcher.find('Соколов и Пётр Соколов');
    expect(found.has('соколов')).toBe(true);
    expect(found.has('пётр соколов')).toBe(true);
  });

  it('пустой текст и пустой набор не падают', () => {
    expect(names('Иван').find('').size).toBe(0);
    expect(names().find('Иван').size).toBe(0);
  });

  it('имя с цифрами и дефисом не разрезается границей', () => {
    const matcher = names('Зона-7');
    expect(matcher.find('Зона-7 открыта').has('зона-7')).toBe(true);
    expect(matcher.find('Зона-7x').has('зона-7')).toBe(false);
  });
});
