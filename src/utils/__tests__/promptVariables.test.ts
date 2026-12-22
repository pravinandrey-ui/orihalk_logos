import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import { resolvePromptVariables } from '../chapterVolume';
import {
  PROMPT_VARIABLES,
  PROMPT_VARIABLE_TOKENS,
  applyPromptVariables,
} from '../promptVariables';

const asBook = (value: unknown) => value as unknown as Book;

describe('applyPromptVariables', () => {
  const vars = resolvePromptVariables(
    asBook({ generationConfig: { chapterWordRange: { min: 500, max: 1499 }, targetChapterCount: 12 } })
  );

  it('подставляет диапазон объёма из книги', () => {
    expect(applyPromptVariables('Объём: {{chapterWords}} слов', vars)).toBe(
      'Объём: 500–1499 слов'
    );
  });

  it('подставляет границы и число глав', () => {
    expect(
      applyPromptVariables('минимум {{chapterWordMin}}, максимум {{chapterWordMax}}', vars)
    ).toBe('минимум 500, максимум 1499');
    expect(applyPromptVariables('глав: {{chapterCount}}', vars)).toBe('глав: 12');
  });

  it('не трогает незнакомые токены', () => {
    expect(applyPromptVariables('{{unknown}} и {{chapterWords}}', vars)).toBe(
      '{{unknown}} и 500–1499'
    );
  });

  it('возвращает текст без плейсхолдеров как есть', () => {
    const text = 'Обычная инструкция без переменных.';
    expect(applyPromptVariables(text, vars)).toBe(text);
    expect(applyPromptVariables('', vars)).toBe('');
  });

  it('реестр токенов совпадает с поддерживаемыми переменными', () => {
    // Токены сборника (`{{storyCount}}`, `{{chaptersPerStory}}`) появились вместе
    // с типом «сборник»: у книги и рассказа они честно равны 1, но подставляются
    // тем же реестром, поэтому и в списке они стоят рядом.
    expect(PROMPT_VARIABLE_TOKENS).toEqual([
      '{{chapterWords}}',
      '{{chapterWordMin}}',
      '{{chapterWordMax}}',
      '{{chapterCount}}',
      '{{chaptersToFinale}}',
      '{{finaleChapter}}',
      '{{storyCount}}',
      '{{chaptersPerStory}}',
    ]);
    expect(PROMPT_VARIABLES.every(variable => variable.label && variable.description)).toBe(true);
  });

  it('подставляет движение к финалу', () => {
    expect(applyPromptVariables('до финала: {{chaptersToFinale}}', vars)).toBe('до финала: 12');
    expect(applyPromptVariables('финал: {{finaleChapter}}', vars)).toBe('финал: 12');
  });

  it('без заданного объёма главы плейсхолдер честно говорит «не задан»', () => {
    expect(applyPromptVariables('{{chapterWords}}', resolvePromptVariables(null))).toBe(
      'не задан'
    );
  });
});
