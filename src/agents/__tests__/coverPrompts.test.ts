import { describe, expect, it } from 'vitest';
import { buildCoverArtistUserPrompt, buildCoverPromptFallback } from '../runner/coverPrompts';
import { makeBook } from '../../test/factories';
import type { BookCover } from '../../types/cover';

/**
 * Заказ на обложку: подпись автора — данные книги.
 *
 * Раньше в задании было только «если автор не задан — пустая строка», и в
 * API-режиме модель просто не видела имени: поле `author` в ответе оставалось
 * пустым. Теперь заполненное поле «Автор» приезжает строкой «Подпись автора: …»,
 * а придумывать имя по-прежнему запрещено.
 */
const cover = (author: string): BookCover => ({
  author,
  showText: true,
  position: 'bottom',
  align: 'center',
  ink: 'light',
  scrim: true,
  updatedAt: 0,
});

describe('buildCoverPromptFallback — крючок', () => {
  it('не подставляет синопсис в строку-крючок', () => {
    const book = makeBook({ synopsis: 'Длинный синопсис, который раньше становился крючком.' });
    expect(buildCoverPromptFallback(book).tagline).toBe('');
  });
});

describe('buildCoverArtistUserPrompt — подпись автора', () => {
  it('добавляет подпись автора, когда поле заполнено', () => {
    const prompt = buildCoverArtistUserPrompt(makeBook({ cover: cover('Марина Соколова') }));
    expect(prompt).toContain('Подпись автора: Марина Соколова');
    expect(prompt).toContain('подпись автора бери из данных книги');
  });

  it('не добавляет строку, когда автора нет', () => {
    const prompt = buildCoverArtistUserPrompt(makeBook());
    expect(prompt).not.toContain('Подпись автора:');
    // Задание всё равно напоминает правило: пустое поле — пустая строка.
    expect(prompt).toContain('иначе пустая строка');
  });

  it('не считает подписью одни пробелы', () => {
    const prompt = buildCoverArtistUserPrompt(makeBook({ cover: cover('   ') }));
    expect(prompt).not.toContain('Подпись автора:');
  });
});
