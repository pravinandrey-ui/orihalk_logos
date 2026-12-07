import { describe, it, expect } from 'vitest';
import { applyPresetToBookStyle } from '../styleOperators';
import { genreStylePresetForSet } from '../../../data/genreStylePresets';
import type { AuthorStyleSelection, BookStyleConfig } from '../../../types/book';

/** Авторский профиль-заглушка: вес и порядок — единственное, что здесь важно. */
function author(name: string, weight = 50): AuthorStyleSelection {
  return { authorName: name, weight };
}

const detective = genreStylePresetForSet('detective')!;
const darkFantasy = genreStylePresetForSet('darkFantasy')!;

describe('applyPresetToBookStyle — единственный путь записи манеры', () => {
  /** Комбинация из двух авторов: пресет обязан её заменить, а не дополнить. */
  const current: BookStyleConfig = {
    selectedGenres: ['Детектив'],
    selectedAuthors: [author('Достоевский Ф. М.', 100), author('Аберкромби Джо', 40)],
    userQuotes: { 'Достоевский Ф. М.': 'свой образец', [darkFantasy.name]: 'старый' },
  };

  it('заменяет комбинацию одной манере с весом 100', () => {
    const next = applyPresetToBookStyle(current, detective);

    expect(next.selectedAuthors).toHaveLength(1);
    expect(next.selectedAuthors[0].authorName).toBe(detective.name);
    expect(next.selectedAuthors[0].weight).toBe(100);
    // Снимок профиля едет в книгу: генерация не зависит от реестра пресетов.
    expect(next.selectedAuthors[0].styleProfile?.style.tonality).toBe(
      detective.style.tonality
    );
  });

  it('ручной пресет и пресет модели дают одну и ту же форму записи', () => {
    const manual = applyPresetToBookStyle(current, {
      id: 'custom',
      name: 'Своя манера',
      genre: 'Детектив',
      style: detective.style,
    });
    const fromModel = applyPresetToBookStyle(current, {
      id: 'model',
      name: 'Своя манера',
      genre: 'Детектив',
      style: detective.style,
    });

    expect(manual.selectedAuthors).toEqual(fromModel.selectedAuthors);
    expect(manual.selectedAuthors).toHaveLength(1);
  });

  it('жанры книги сохраняются: пресет отвечает за манеру, не за фильтр', () => {
    expect(applyPresetToBookStyle(current, detective).selectedGenres).toEqual(['Детектив']);
  });

  it('образцы удалённой манеры вычищаются', () => {
    expect(applyPresetToBookStyle(current, detective).userQuotes ?? {}).toEqual({});
  });

  it('у книги без стиля заводит базу по жанру пресета', () => {
    const next = applyPresetToBookStyle(undefined, detective);
    expect(next.selectedAuthors).toHaveLength(1);
    expect(next.selectedGenres).toEqual([detective.genre]);
  });
});
