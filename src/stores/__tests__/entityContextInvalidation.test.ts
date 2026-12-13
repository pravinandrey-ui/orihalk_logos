import { describe, it, expect, beforeEach } from 'vitest';
import { stubWebStorage } from '../../test/helpers/storage';
import { makeBook, makeChapter } from '../../test/factories';
import { useBookStore } from '../useBookStore';
import {
  contextCacheSize,
  getRelevantContext,
  invalidateContextCache,
} from '../../utils/contextBuilder';
import type { Character } from '../../types/entities';

/**
 * Адресованные правки сущностей (сжатие Библии, разбор импорта) идут мимо
 * `updateCharacter`/`updateLocation`, поэтому обязаны сами сбрасывать кэш
 * контекста: иначе планировщик и прозаик получили бы старый лор.
 */
describe('адресованная правка сущности', () => {
  beforeEach(() => {
    stubWebStorage();
    invalidateContextCache();
  });

  it('инвалидирует кэш контекста книги', () => {
    const book = makeBook({
      id: 'entity-cache-book',
      chapters: [makeChapter({ id: 'ec1', number: 1, content: 'Текст первой главы.' })],
    });
    const character = {
      id: 'ec1-char',
      name: 'Ария',
      status: 'active',
      description: 'Исходное описание.',
    } as Character;
    book.entities.characters = [character];
    useBookStore.setState({ currentBook: book });

    const before = getRelevantContext(book, 2);
    expect(contextCacheSize()).toBeGreaterThan(0);

    useBookStore.getState().updateCharacterFor(book.id, {
      ...character,
      description: 'Сжатое описание.',
    });

    expect(contextCacheSize()).toBe(0);
    const after = getRelevantContext(useBookStore.getState().currentBook!, 2);
    expect(after).toContain('Сжатое описание.');
    expect(after).not.toBe(before);
  });
});
