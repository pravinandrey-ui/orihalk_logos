import { describe, it, expect } from 'vitest';
import {
  parseBetaRemarks,
  parseBetaStrengths,
  parseEmotionalCurve,
  stripEmotionalCurve,
} from '../betaFeedback';
import { parseNumberedPoints } from '../../types/revision';

const FULL_ANSWER = [
  '[ЭМОЦИОНАЛЬНАЯ КРИВАЯ ГЛАВЫ]',
  'Начало: читатель входит в главу с настороженным любопытством.',
  'Середина: напряжение растёт вокруг погасшей линзы маяка.',
  'Конец: глава закрывается глухим холодом и тревогой.',
  '',
  '1. Первое впечатление: начало удерживает с первой строки.',
  '2. Кому веришь: Виктор живой, Морган пока картонный.',
  '3. Темп: середина провисает на описаниях шторма.',
  '4. Запомнилось: реплика про погасший свет.',
  '5. Интрига: почему маяк погас именно сейчас?',
].join('\n');

describe('parseEmotionalCurve', () => {
  it('extracts the three steps of the curve', () => {
    const curve = parseEmotionalCurve(FULL_ANSWER);
    expect(curve).toEqual({
      beginning: 'читатель входит в главу с настороженным любопытством.',
      middle: 'напряжение растёт вокруг погасшей линзы маяка.',
      end: 'глава закрывается глухим холодом и тревогой.',
    });
  });

  it('accepts bold labels and a bare header', () => {
    const text = [
      'ЭМОЦИОНАЛЬНАЯ КРИВАЯ ГЛАВЫ',
      '**Начало:** любопытство.',
      '**Середина:** рост напряжения.',
      '**Конец:** тихая тревога.',
    ].join('\n');
    expect(parseEmotionalCurve(text)).toEqual({
      beginning: 'любопытство.',
      middle: 'рост напряжения.',
      end: 'тихая тревога.',
    });
  });

  it('returns null when the block is absent', () => {
    expect(parseEmotionalCurve('Просто отзыв без кривой.')).toBeNull();
    expect(parseEmotionalCurve('')).toBeNull();
    expect(parseEmotionalCurve(null)).toBeNull();
  });

  it('returns null for an incomplete curve', () => {
    const partial = ['Начало: любопытство.', 'Середина: напряжение.'].join('\n');
    expect(parseEmotionalCurve(partial)).toBeNull();
  });
});

describe('stripEmotionalCurve', () => {
  it('removes the curve and keeps the numbered feedback', () => {
    const stripped = stripEmotionalCurve(FULL_ANSWER);
    expect(stripped).not.toContain('ЭМОЦИОНАЛЬНАЯ КРИВАЯ');
    expect(stripped).not.toContain('Начало:');
    expect(stripped).not.toContain('Середина:');
    expect(stripped).not.toContain('Конец:');
    expect(stripped).toContain('1. Первое впечатление');
    expect(stripped).toContain('5. Интрига');
  });

  it('keeps curve lines out of parseNumberedPoints', () => {
    const points = parseNumberedPoints(stripEmotionalCurve(FULL_ANSWER));
    expect(points).toHaveLength(5);
    expect(points.every(p => !/^(Начало|Середина|Конец)\s*:/i.test(p))).toBe(true);
    expect(points[0]).toBe('Первое впечатление: начало удерживает с первой строки.');
  });

  it('returns the text unchanged when there is no curve', () => {
    const text = '1. Только отзыв.\n2. Без кривой.';
    expect(stripEmotionalCurve(text)).toBe(text);
  });

  it('handles empty input', () => {
    expect(stripEmotionalCurve('')).toBe('');
    expect(stripEmotionalCurve(null)).toBe('');
  });

  it('collapses the blank lines left by the removed block', () => {
    const stripped = stripEmotionalCurve(FULL_ANSWER);
    expect(stripped).not.toMatch(/\n{3,}/);
    expect(stripped.startsWith('1.')).toBe(true);
  });
});

/**
 * Новый ответ беты: кривая → «что работает» → «замечания». В паспорт правок
 * едут только замечания — иначе ревизия правит то, что читателю понравилось.
 */
const THREE_BLOCK_ANSWER = [
  '[ЭМОЦИОНАЛЬНАЯ КРИВАЯ ГЛАВЫ]',
  'Начало: настороженное любопытство.',
  'Середина: напряжение вокруг маяка.',
  'Конец: глухой холод.',
  '',
  '[ЧТО РАБОТАЕТ]',
  '- Реплика про погасший свет держит сцену.',
  '- Виктор звучит живым.',
  '',
  '[ЗАМЕЧАНИЯ]',
  '1. Середина провисает на описаниях шторма.',
  '2. Морган пока картонный: нет ни одной детали о нём.',
].join('\n');

describe('parseBetaRemarks', () => {
  it('берёт только блок замечаний', () => {
    expect(parseBetaRemarks(THREE_BLOCK_ANSWER)).toEqual([
      'Середина провисает на описаниях шторма.',
      'Морган пока картонный: нет ни одной детали о нём.',
    ]);
  });

  it('похвала из «Что работает» в замечания не попадает', () => {
    const remarks = parseBetaRemarks(THREE_BLOCK_ANSWER);
    expect(remarks.join(' ')).not.toContain('держит сцену');
    expect(remarks.join(' ')).not.toContain('Виктор звучит живым');
  });

  it('читает старый ответ без заголовков: нумерованные пункты после кривой', () => {
    const legacy = [
      '[ЭМОЦИОНАЛЬНАЯ КРИВАЯ ГЛАВЫ]',
      'Начало: любопытство.',
      'Середина: напряжение.',
      'Конец: тревога.',
      '1. Живой диалог у колодца.',
      '2. Провисает середина.',
    ].join('\n');
    expect(parseBetaRemarks(legacy)).toEqual([
      'Живой диалог у колодца.',
      'Провисает середина.',
    ]);
  });

  it('пустой блок замечаний — это «дефектов нет», а не весь текст', () => {
    const text = '[ЗАМЕЧАНИЯ]\n\n[ЧТО РАБОТАЕТ]\n- Всё держит.';
    expect(parseBetaRemarks(text)).toEqual([]);
  });

  it('без структуры возвращает нумерованные пункты', () => {
    expect(parseBetaRemarks('1. Хочется больше эмоций\n2. Диалоги живые')).toEqual([
      'Хочется больше эмоций',
      'Диалоги живые',
    ]);
    expect(parseBetaRemarks('')).toEqual([]);
  });
});

describe('parseBetaStrengths', () => {
  it('показывает похвалу для чтения', () => {
    expect(parseBetaStrengths(THREE_BLOCK_ANSWER)).toEqual([
      'Реплика про погасший свет держит сцену.',
      'Виктор звучит живым.',
    ]);
  });

  it('без блока похвалы — пусто', () => {
    expect(parseBetaStrengths('1. Хочется больше эмоций')).toEqual([]);
    expect(parseBetaStrengths(null)).toEqual([]);
  });
});
