import { describe, it, expect } from 'vitest';
import { toggleBookGenre } from '../bookStyleGenres';
import type { BookStyleConfig } from '../../types/book';

/**
 * Жанровые ориентиры книги — одно правило для Библии, мастера и модалки стиля.
 *
 * Кейсы держат два обещания: `genre` — проекция выбора (сняли последний жанр —
 * поле пустое), а остальной конфиг стиля переживает клик по жанру без потерь
 * (`updateBookStyle` заменяет конфиг целиком).
 */

const config: BookStyleConfig = {
  selectedGenres: ['Детектив'],
  selectedAuthors: [{ authorName: 'Лев Толстой', weight: 2 }],
  styleRules: ['Короткие абзацы'],
  styleAvoid: ['Штампы'],
  styleVariance: 'free',
  customToneInstructions: 'Сухо и по делу',
};

describe('toggleBookGenre', () => {
  it('добавляет жанр, сохраняя правила стиля, авторов и гибкость манеры', () => {
    const result = toggleBookGenre(config, 'Хоррор');

    expect(result.styleConfig.selectedGenres).toEqual(['Детектив', 'Хоррор']);
    expect(result.styleConfig.selectedAuthors).toEqual(config.selectedAuthors);
    expect(result.styleConfig.styleRules).toEqual(['Короткие абзацы']);
    expect(result.styleConfig.styleAvoid).toEqual(['Штампы']);
    expect(result.styleConfig.styleVariance).toBe('free');
    expect(result.styleConfig.customToneInstructions).toBe('Сухо и по делу');
    // Исходный конфиг не мутируется: замену делает стор, а не функция.
    expect(config.selectedGenres).toEqual(['Детектив']);
    expect(result.genre).toBe('Детектив, Хоррор');
  });

  it('снятие последнего жанра очищает и выбор, и жанр книги', () => {
    const result = toggleBookGenre({ selectedGenres: ['Детектив'], selectedAuthors: [] }, 'Детектив');

    expect(result.styleConfig.selectedGenres).toEqual([]);
    // Раньше здесь оставалось прежнее значение — снять жанр было невозможно.
    expect(result.genre).toBe('');
  });

  it('книга без настроенного стиля получает конфиг из одного жанра', () => {
    const result = toggleBookGenre(undefined, 'Фэнтези');

    expect(result.styleConfig).toEqual({ selectedGenres: ['Фэнтези'], selectedAuthors: [] });
    expect(result.genre).toBe('Фэнтези');
  });

  it('лишние пробелы в имени жанра не создают двойной записи', () => {
    const result = toggleBookGenre({ selectedGenres: ['Хоррор'], selectedAuthors: [] }, '  Хоррор  ');

    expect(result.styleConfig.selectedGenres).toEqual([]);
    expect(result.genre).toBe('');
  });
});
