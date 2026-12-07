import { describe, it, expect } from 'vitest';
import { isMarkupOnlyChange } from '../textVersion';

describe('isMarkupOnlyChange', () => {
  it('жирный, курсив, подчёркивание и системный блок — только разметка', () => {
    expect(isMarkupOnlyChange('Он вошёл.', '**Он** вошёл.')).toBe(true);
    expect(isMarkupOnlyChange('Он тихо вошёл.', 'Он *тихо* вошёл.')).toBe(true);
    expect(isMarkupOnlyChange('Он вошёл.', '__Он__ вошёл.')).toBe(true);
    expect(isMarkupOnlyChange('Дверь открыта.', '[[Дверь открыта.]]')).toBe(true);
  });

  it('цитата — тоже только разметка', () => {
    expect(isMarkupOnlyChange('Он вошёл.\nДверь закрылась.', '> Он вошёл.\nДверь закрылась.')).toBe(
      true
    );
  });

  it('смешанная разметка на абзаце — не правка текста', () => {
    const prev = 'Ирис сжала компас.\nДверь закрылась.';
    const next = '**Ирис** сжала *компас*.\n> Дверь закрылась.';
    expect(isMarkupOnlyChange(prev, next)).toBe(true);
  });

  it('снятие разметки — не правка текста', () => {
    expect(isMarkupOnlyChange('**Он** вошёл.', 'Он вошёл.')).toBe(true);
  });

  it('замена слова — правка текста', () => {
    expect(isMarkupOnlyChange('Он вошёл.', 'Она вошла.')).toBe(false);
    expect(isMarkupOnlyChange('Он вошёл.', '**Он** вышел.')).toBe(false);
  });

  it('добавленный абзац — правка текста', () => {
    expect(isMarkupOnlyChange('Он вошёл.', 'Он вошёл.\n\nДверь закрылась.')).toBe(false);
  });

  it('висящий маркер считается правкой: чистый текст отличается', () => {
    expect(isMarkupOnlyChange('Он вошёл.', '**Он вошёл.')).toBe(false);
  });

  it('одинаковые строки — не изменение', () => {
    expect(isMarkupOnlyChange('Он вошёл.', 'Он вошёл.')).toBe(false);
    expect(isMarkupOnlyChange('', '')).toBe(false);
    expect(isMarkupOnlyChange(null, undefined)).toBe(false);
  });

  it('пустой текст и текст с разметкой различаются', () => {
    expect(isMarkupOnlyChange('', '**  **')).toBe(false);
  });
});
