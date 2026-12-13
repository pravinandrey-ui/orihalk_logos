import { describe, it, expect, beforeEach } from 'vitest';
import { buildEditorUserPrompt, buildReviserUserPrompt, buildWriterUserPrompt } from '../runner';
import { BLOCK_MARKERS } from '../runner/stageContracts';
import type { Book } from '../../types/book';
import { makeBook } from '../../test/factories';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

/** Книга без стилевого профиля: ни авторов, ни тона — только жанр. */
function bookWithoutStyle(): Book {
  const book = makeBook({ genre: 'Мистика' });
  delete book.styleConfig;
  return book;
}

function withStyle(): Book {
  return makeBook({
    genre: 'Мистика',
    styleConfig: {
      selectedAuthors: [],
      selectedGenres: ['Мистика'],
      customToneInstructions: '',
      userQuotes: {},
    },
  });
}

describe('книга без стилевого профиля не теряет жанр', () => {
  it('писатель получает жанровые рамки в стилевом блоке', () => {
    const prompt = buildWriterUserPrompt(bookWithoutStyle(), 1, 'План первой главы');

    expect(prompt).toMatch(BLOCK_MARKERS.style!);
    expect(prompt).toContain('Жанровые рамки и атмосфера: Мистика');
    // Жанр приходит ровно один раз: писатель читает контекст без genreGuidance.
    expect(prompt.match(/Жанровые рамки и атмосфера:/g)).toHaveLength(1);
  });

  it('редактор и ревизор видят ту же рамку', () => {
    const book = bookWithoutStyle();

    expect(buildEditorUserPrompt(book, 'Текст главы.')).toContain('Жанровые рамки и атмосфера: Мистика');
    expect(buildReviserUserPrompt('Текст главы.', 'Ослабить темп.', book)).toContain(
      'Жанровые рамки и атмосфера: Мистика'
    );
  });

  it('со стилевым профилем блок остаётся прежним и не дублируется', () => {
    const prompt = buildWriterUserPrompt(withStyle(), 1, 'План первой главы');

    expect(prompt).toMatch(BLOCK_MARKERS.style!);
    expect(prompt.match(/Жанровые рамки и атмосфера:/g)).toHaveLength(1);
  });

  it('образец голоса уходит писателю и редактору', () => {
    const book = withStyle();
    book.styleConfig = {
      ...book.styleConfig!,
      voiceSample: 'Свет маяка падал на воду и не отражался. Илья считал вдохи.',
    };
    for (const prompt of [
      buildWriterUserPrompt(book, 1, 'План первой главы'),
      buildEditorUserPrompt(book, 'Текст главы.'),
    ]) {
      expect(prompt).toContain('[ОБРАЗЕЦ ГОЛОСА]');
      expect(prompt).toContain('Свет маяка падал на воду');
    }
  });

  it('без образца блока нет', () => {
    const prompt = buildWriterUserPrompt(withStyle(), 1, 'План первой главы');
    expect(prompt).not.toContain('[ОБРАЗЕЦ ГОЛОСА]');
  });
});
