import { describe, it, expect } from 'vitest';
import {
  buildOutlinerUserPrompt,
  buildWriterUserPrompt,
} from '../runner/promptBuilders';
import { makeBook, makeChapter } from '../../test/factories';

/**
 * «Дописать книгу»: направление автора — динамический блок user-промпта.
 *
 * Он не входит в статичный system, поэтому не меняет отпечатки, и появляется
 * только у книг, где автор явно дописывает начатое. Без поля промпты остаются
 * прежними.
 */
describe('направление продолжения в промптах', () => {
  const book = makeBook({
    continuationDirection: 'Вернуть линию маяка, не вводить новых главных героев.',
    chapters: [
      makeChapter({ id: 'c1', number: 1, content: 'Маяк погас.' }),
      makeChapter({ id: 'c2', number: 2, plan: '' }),
    ],
  });

  it('планировщик видит направление до текущей задачи', () => {
    const prompt = buildOutlinerUserPrompt(book, 2);

    expect(prompt).toContain('[НАПРАВЛЕНИЕ ПРОДОЛЖЕНИЯ]');
    expect(prompt).toContain('Вернуть линию маяка');
    expect(prompt).toContain('Уже написанные главы — канон');
    expect(prompt.indexOf('[НАПРАВЛЕНИЕ ПРОДОЛЖЕНИЯ]')).toBeLessThan(
      prompt.indexOf('[ТЕКУЩАЯ ЗАДАЧА]')
    );
  });

  it('писатель видит направление рядом с планом', () => {
    const prompt = buildWriterUserPrompt(book, 2, 'План главы.');
    expect(prompt).toContain('[НАПРАВЛЕНИЕ ПРОДОЛЖЕНИЯ]');
    expect(prompt).toContain('Вернуть линию маяка');
  });

  it('без направления блок не появляется', () => {
    const plain = makeBook({
      chapters: [makeChapter({ id: 'c1', number: 1 }), makeChapter({ id: 'c2', number: 2 })],
    });
    expect(buildOutlinerUserPrompt(plain, 2)).not.toContain('[НАПРАВЛЕНИЕ ПРОДОЛЖЕНИЯ]');
    expect(buildWriterUserPrompt(plain, 2, 'План.')).not.toContain(
      '[НАПРАВЛЕНИЕ ПРОДОЛЖЕНИЯ]'
    );
  });
});
