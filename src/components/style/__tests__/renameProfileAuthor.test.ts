import { describe, expect, it } from 'vitest';
import { renameProfileAuthor } from '../styleOperators';
import type { BookStyleConfig } from '../../../types/book';

/**
 * Переименование автора в комбинации стиля книги.
 *
 * Связь «книга → манера» держится на **имени** записи (пресет ищется по
 * `authorName` в `selectedAuthors`), поэтому переименование пресета без этой
 * правки потеряло бы манеру книги. И наоборот: несовпадение не пишет книгу —
 * иначе каждая правка названия давала бы пустую запись.
 */
function config(): BookStyleConfig {
  return {
    selectedGenres: ['Мистика'],
    selectedAuthors: [
      { authorName: 'Манера: Тихий роман', weight: 100 },
      { authorName: 'Достоевский Ф. М.', weight: 50 },
    ],
    customToneInstructions: 'без пафоса',
  };
}

describe('renameProfileAuthor', () => {
  it('переименовывает только совпавшее имя и сохраняет веса и жанры', () => {
    const result = renameProfileAuthor(config(), 'Манера: Тихий роман', 'Манера: Новое имя');

    expect(result?.selectedAuthors.map(author => author.authorName)).toEqual([
      'Манера: Новое имя',
      'Достоевский Ф. М.',
    ]);
    expect(result?.selectedAuthors[0].weight).toBe(100);
    expect(result?.selectedGenres).toEqual(['Мистика']);
    expect(result?.customToneInstructions).toBe('без пафоса');
  });

  it('не мутирует исходный конфиг', () => {
    const before = config();

    renameProfileAuthor(before, 'Манера: Тихий роман', 'Манера: Новое имя');

    expect(before.selectedAuthors[0].authorName).toBe('Манера: Тихий роман');
  });

  it('при несовпадении возвращает тот же объект: книга не пишется зря', () => {
    const before = config();

    expect(renameProfileAuthor(before, 'Манера: Чужая книга', 'Манера: Новое имя')).toBe(before);
  });

  it('то же имя и отсутствие конфига — не правка', () => {
    const before = config();

    expect(renameProfileAuthor(before, 'Манера: Тихий роман', 'Манера: Тихий роман')).toBe(before);
    expect(renameProfileAuthor(undefined, 'Манера: Тихий роман', 'Манера: Новое имя')).toBeUndefined();
  });
});
