import type { Book, Chapter, VersionSnapshot } from '../../types/book';
import type { EntitiesState } from '../../types/entities';
import { countWords } from '../../utils/words';
import { nextId } from './ids';

/** Фиксированная «сейчас»: тест не стареет. Нужно реальное время — `vi.setSystemTime`. */
export const TEST_NOW = Date.UTC(2025, 0, 1);

export function emptyEntities(): EntitiesState {
  return { characters: [], locations: [], items: [], plotLines: [] };
}

/**
 * Глава в форме `Chapter`: обязательные поля заполнены, `wordCount` считается
 * тем же правилом, что и в приложении (`utils/words.countWords`), а не «на глаз».
 */
export function makeChapter(overrides: Partial<Chapter> = {}): Chapter {
  const content = overrides.content ?? '';
  const plan = overrides.plan ?? 'Вводная сцена: знакомство с героем.';
  return {
    id: nextId('chapter'),
    number: 1,
    title: 'Глава 1: Пролог',
    plan,
    content,
    entitiesChanged: [],
    contentHistory: [],
    wordCount: countWords(content),
    ...overrides,
  };
}

/** Снимок версии текста: `wordCount` тоже производный, а не «на глаз». */
export function makeVersion(overrides: Partial<VersionSnapshot> = {}): VersionSnapshot {
  const content = overrides.content ?? 'Прошлая версия текста.';
  return {
    id: nextId('version'),
    timestamp: TEST_NOW,
    content,
    description: 'Срез перед изменением',
    wordCount: countWords(content),
    ...overrides,
  };
}

/**
 * Валидная книга по умолчанию: одна глава, пустая Библия, фиксированные даты.
 * Аргумент — `Partial<Book>`, поэтому `makeBook({ title: 'Мой текст' })` читается
 * как объявление намерения, а не как копипаст структуры.
 *
 * Жанр по умолчанию — канон из `GENRE_ALIASES` («Мистика»): неканонический
 * «Мистический детектив» на каждом кейсе писал в stderr `[genreAliases]
 * Неизвестный жанр` и топило настоящие проблемы прогона. Кейсам, которым нужен
 * именно неизвестный жанр, — тишина через `silenceGenreWarnings()`.
 */
export function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: nextId('book'),
    title: 'Книга для тестов',
    genre: 'Мистика',
    synopsis: 'Синопсис книги, на которой проверяется гипотеза теста.',
    kind: 'book',
    entities: emptyEntities(),
    chapters: [makeChapter()],
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    ...overrides,
  };
}
