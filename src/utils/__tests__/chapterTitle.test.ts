import { describe, it, expect } from 'vitest';
import {
  MAX_CHAPTER_TITLE_CHARS,
  MAX_CHAPTER_TITLE_WORDS,
  isChapterTitleTooLong,
  normalizeChapterTitle,
} from '../chapterTitle';

describe('normalizeChapterTitle', () => {
  it('оставляет короткое название как есть', () => {
    expect(normalizeChapterTitle('Тихий маяк')).toBe('Тихий маяк');
  });

  it.each([
    ['**Тихий маяк**', 'Тихий маяк'],
    ['## Тихий маяк', 'Тихий маяк'],
    ['«Тихий маяк»', 'Тихий маяк'],
    ['"Тихий маяк"', 'Тихий маяк'],
    ['12. Тихий маяк', 'Тихий маяк'],
    ['- Тихий маяк', 'Тихий маяк'],
    ['Тихий маяк.', 'Тихий маяк'],
    ['Тихий маяк…', 'Тихий маяк'],
    ['Тихий маяк —', 'Тихий маяк'],
    ['Тихий маяк:', 'Тихий маяк'],
    ['  Тихий   маяк  ', 'Тихий маяк'],
  ])('снимает разметку и хвосты: %s', (raw, expected) => {
    expect(normalizeChapterTitle(raw)).toBe(expected);
  });

  it('делает первую букву заглавной', () => {
    // Модель и автор набирают строчными: «глава первая» — это подпись, а не
    // интонация, поэтому капитализация живёт в общем нормализаторе.
    expect(normalizeChapterTitle('глава первая')).toBe('Глава первая');
    expect(normalizeChapterTitle('  «тихий маяк»')).toBe('Тихий маяк');
  });

  it('ставит запятую перед придаточным «где/который»', () => {
    expect(normalizeChapterTitle('Лес где лжёт вероятность')).toBe(
      'Лес, где лжёт вероятность'
    );
    expect(normalizeChapterTitle('Лес, где лжёт вероятность')).toBe(
      'Лес, где лжёт вероятность'
    );
  });

  it('режет название до семи слов по границе слова', () => {
    const raw = 'Та ночь когда всё изменилось и никто не пожалел о случившемся';
    const title = normalizeChapterTitle(raw);

    expect(title.split(' ')).toHaveLength(MAX_CHAPTER_TITLE_WORDS);
    expect(title).toBe('Та ночь когда всё изменилось и никто');
  });

  it('не ставит многоточие при обрезке', () => {
    const title = normalizeChapterTitle('Раз два три четыре пять шесть семь восемь…');

    expect(title.endsWith('…')).toBe(false);
    expect(title.endsWith('.')).toBe(false);
  });

  it('страхует по символам, если слова слишком длинные', () => {
    const monster = 'а'.repeat(MAX_CHAPTER_TITLE_CHARS + 40);
    const title = normalizeChapterTitle(`${monster} хвост`);

    expect(title.length).toBeLessThanOrEqual(MAX_CHAPTER_TITLE_CHARS);
    expect(title.endsWith('…')).toBe(false);
  });

  it('возвращает fallback для пустого ввода', () => {
    expect(normalizeChapterTitle('')).toBe('');
    expect(normalizeChapterTitle(null)).toBe('');
    expect(normalizeChapterTitle('   ', 'Глава 4')).toBe('Глава 4');
    expect(normalizeChapterTitle('...', 'Глава 5')).toBe('Глава 5');
  });

  it('сохраняет однобуквенное и однocловное название', () => {
    expect(normalizeChapterTitle('Я')).toBe('Я');
    expect(normalizeChapterTitle('Пролог')).toBe('Пролог');
  });
});

describe('isChapterTitleTooLong', () => {
  it('молчит на коротком названии', () => {
    expect(isChapterTitleTooLong('Тихий маяк')).toBe(false);
    expect(isChapterTitleTooLong('')).toBe(false);
  });

  it('срабатывает по словам и по символам', () => {
    expect(isChapterTitleTooLong('раз два три четыре пять шесть семь восемь')).toBe(true);
    expect(isChapterTitleTooLong('а'.repeat(MAX_CHAPTER_TITLE_CHARS + 1))).toBe(true);
  });
});
