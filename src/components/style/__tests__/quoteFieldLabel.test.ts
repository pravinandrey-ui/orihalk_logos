import { describe, expect, it } from 'vitest';
import { quoteFieldLabel } from '../styleOperators';

/**
 * Подпись образца — это **имя поля**, а не бейдж рядом с текстом.
 *
 * Один источник подписей на панель автора, панель пресета и превью импорта:
 * иначе «Пример фраз» в одном разделе и «Пересказ» в другом называли бы одну и
 * ту же запись по-разному.
 */
describe('quoteFieldLabel', () => {
  it('пересказ называется «Пример фраз»', () => {
    expect(quoteFieldLabel('paraphrase')).toBe('Пример фраз');
  });

  it('общественное достояние названо полностью', () => {
    expect(quoteFieldLabel('public-domain')).toBe('Фрагмент в общественном достоянии');
  });

  it('свой текст называется «Ваш образец» в обеих формах источника', () => {
    expect(quoteFieldLabel('user')).toBe('Ваш образец');
    expect(quoteFieldLabel('user-provided')).toBe('Ваш образец');
  });

  it('ни одна подпись не пустая', () => {
    for (const source of ['paraphrase', 'public-domain', 'user', 'user-provided'] as const) {
      expect(quoteFieldLabel(source).length).toBeGreaterThan(0);
    }
  });
});
