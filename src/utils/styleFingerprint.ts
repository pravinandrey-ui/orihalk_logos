/**
 * Отпечаток стиля книги — «в каких стилевых условиях писался текст».
 *
 * Живёт в провенансе прогона (`Chapter.run.styleFingerprint`). Отпечаток
 * устойчив к порядку выбора: жанры и авторы сортируются. Веса авторов входят в
 * отпечаток, потому что 60/40 и 90/10 — разные условия письма.
 *
 * Второго источника правды по стилю нет: текст промпта по-прежнему собирает
 * только `buildStyleInstruction`, веса — пользовательский выбор книги как есть.
 */

import type { Book } from '../types/book';

function normalizeText(value: string | undefined | null): string {
  return (value || '').trim();
}

/**
 * Стабильная строка вида `жанр+жанр|автор:60+автор:40|tone|quotes`.
 * Пустая книга без стиля даёт пустую строку — это валидный отпечаток.
 */
export function buildStyleFingerprint(book: Book | null | undefined): string {
  const cfg = book?.styleConfig;
  const genres = [...(cfg?.selectedGenres ?? [])]
    .map(normalizeText)
    .filter(Boolean)
    .sort();
  const authors = [...(cfg?.selectedAuthors ?? [])]
    .map(author => `${normalizeText(author.authorName)}:${Math.round(author.weight)}`)
    .filter(entry => !entry.startsWith(':'))
    .sort();
  const hasTone = normalizeText(cfg?.customToneInstructions).length > 0 ? 'tone' : '';
  const quoteAuthors = Object.keys(cfg?.userQuotes ?? {})
    .map(normalizeText)
    .filter(Boolean)
    .sort();

  const parts = [
    genres.join('+'),
    authors.join('+'),
    hasTone,
    quoteAuthors.length > 0 ? `quotes:${quoteAuthors.join(',')}` : '',
  ];
  return parts.filter(Boolean).join('|');
}

/** Человекочитаемая короткая подпись отпечатка (для карточки провенанса). */
export function describeStyleFingerprint(fingerprint: string | undefined): string {
  if (!fingerprint) return 'Стиль не задан';
  const [genres, authors] = fingerprint.split('|');
  const parts = [genres, authors?.replace(/:\d+/g, '')].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Стиль задан';
}
