import { describe, expect, it } from 'vitest';
import { sourceQuoteMatches } from '../sourceQuoteMatch';

describe('sourceQuoteMatches', () => {
  it('находит точную цитату после нормализации', () => {
    const text = 'Компас лежал на столе, рядом с тетрадью.';
    expect(sourceQuoteMatches('«Компас» — на столе', text)).toBe(true);
  });

  it('терпит ё/е, регистр и пунктуацию', () => {
    const text = 'Он шёл домой и думал о Полине.';
    expect(sourceQuoteMatches('он шел домой...', text)).toBe(true);
  });

  it('терпит падеж и вставленное слово в одном предложении', () => {
    const text = 'Аркадий положил компас на стол и закрыл тетрадь.';
    expect(sourceQuoteMatches('компаса на столе', text)).toBe(true);
  });

  it('терпит цитату с многоточием, если фрагменты есть в тексте', () => {
    const text = 'Кира вошла в класс. На доске проступали тонкие линии.';
    expect(sourceQuoteMatches('Кира вошла… на доске проступали линии', text)).toBe(true);
  });

  it('не принимает выдуманную цитату', () => {
    const text = 'Аркадий закрыл тетрадь и вышел из класса.';
    expect(sourceQuoteMatches('Марена подписала договор кровью', text)).toBe(false);
  });

  it('не склеивает слова из разных предложений', () => {
    const text = 'Кира вошла в класс. Аркадий закрыл тетрадь.';
    expect(sourceQuoteMatches('Кира закрыла договор', text)).toBe(false);
  });

  it('короткую цитату принимает только точным вхождением', () => {
    const text = 'На столе лежал компас.';
    expect(sourceQuoteMatches('на столе', text)).toBe(true);
    expect(sourceQuoteMatches('стол компас', text)).toBe(false);
  });
});
