import { describe, it, expect } from 'vitest';
import { cutServiceEcho, isServiceEchoLine } from '../serviceEcho';

describe('cutServiceEcho', () => {
  it('обрезает блок идей на служебном заголовке [ОБЪЁМ]', () => {
    const raw = [
      '1. Ирис находит вторую половину карты.',
      '2. Разговор со смотрителем маяка.',
      '',
      '[ОБЪЁМ]',
      'Целевой объём: 800–1600 слов.',
      'Не сжимай сцену до пересказа, не растягивай водой.',
    ].join('\n');

    expect(cutServiceEcho(raw)).toBe(
      '1. Ирис находит вторую половину карты.\n2. Разговор со смотрителем маяка.'
    );
  });

  it('обрезает на заголовке с двоеточием', () => {
    expect(cutServiceEcho('Идея.\n[ОБЪЁМ]: 900 слов.')).toBe('Идея.');
  });

  it('не трогает текст без служебного заголовка', () => {
    const raw = '1. Найти карту.\n2. Проверить подвал.';
    expect(cutServiceEcho(raw)).toBe(raw);
  });

  it('не обрезает идею, которая лишь упоминает объём', () => {
    const raw = 'Объём текста в главе вырос — герой говорит быстрее.';
    expect(cutServiceEcho(raw)).toBe(raw);
  });

  it('пустой текст остаётся пустым', () => {
    expect(cutServiceEcho('')).toBe('');
  });
});

describe('isServiceEchoLine', () => {
  it('ловит заголовок в скобках', () => {
    expect(isServiceEchoLine('[ОБЪЁМ]')).toBe(true);
    expect(isServiceEchoLine('  [ФОРМАТ ВЫВОДА]:  ')).toBe(true);
  });

  it('ловит строки-эхо без заголовка', () => {
    expect(isServiceEchoLine('Целевой объём: 800–1600 слов.')).toBe(true);
    expect(isServiceEchoLine('Объём этой главы — по разделу [ИНСТРУКЦИЯ].')).toBe(true);
    expect(isServiceEchoLine('Объём: 800–1600 слов.')).toBe(true);
    expect(isServiceEchoLine('Не сжимай сцену до пересказа.')).toBe(true);
  });

  it('обычная идея не считается эхом', () => {
    expect(isServiceEchoLine('Объём текста в главе вырос — герой говорит быстрее.')).toBe(false);
    expect(isServiceEchoLine('Ирис находит вторую половину карты.')).toBe(false);
    expect(isServiceEchoLine('Разговор со смотрителем маяка.')).toBe(false);
    expect(isServiceEchoLine('')).toBe(false);
  });
});
