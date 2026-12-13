import { beforeEach, describe, expect, it } from 'vitest';
import { buildCriticUserPrompt, buildWriterUserPrompt } from '../runner';
import { makeBook } from '../../test/factories';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

describe('жанровый контракт в промптах', () => {
  it('критик и писатель видят обещание и провалы жанра', () => {
    const book = makeBook({ genre: 'Детектив' });
    const critic = buildCriticUserPrompt(book, 'Текст главы.', 1);
    const writer = buildWriterUserPrompt(book, 1, 'План главы.');

    expect(critic).toContain('[ЖАНРОВЫЙ КОНТРАКТ]');
    expect(critic).toContain('Честная загадка');
    expect(critic).toContain('Проверить:');
    expect(critic).toContain('genreFindings');
    expect(writer).toContain('[ЖАНРОВЫЙ КОНТРАКТ]');
    expect(writer).toContain('Рояль в кустах');
  });

  it('неизвестный жанр блока не добавляет', () => {
    const book = makeBook({ genre: 'Неизвестный жанр' });
    const critic = buildCriticUserPrompt(book, 'Текст главы.', 1);
    expect(critic).not.toContain('[ЖАНРОВЫЙ КОНТРАКТ]');
  });

  it('склейка жанров и поджанр не теряют контракт', () => {
    const composite = makeBook({ genre: 'Фэнтези, Детектив' });
    expect(buildCriticUserPrompt(composite, 'Текст главы.', 1)).toContain(
      '[ЖАНРОВЫЙ КОНТРАКТ]'
    );
    const subgenre = makeBook({ genre: 'Эпическое фэнтези' });
    expect(buildCriticUserPrompt(subgenre, 'Текст главы.', 1)).toContain('Проверить:');
  });
});
