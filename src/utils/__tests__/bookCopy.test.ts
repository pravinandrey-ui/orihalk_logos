import { describe, it, expect } from 'vitest';
import { buildBookCopy, BOOK_COPY_SUFFIX } from '../bookCopy';
import { BOOK_SCHEMA_VERSION } from '../../data/bookSchema';
import type { WizardDraftFields } from '../../types/wizardDraft';
import { makeBook, makeChapter, makeVersion, TEST_NOW } from '../../test/factories';

/**
 * Копия книги — чистые данные: ни хранилища, ни тостов. Проверяем ровно два
 * вопроса, на которые отвечает функция: что переезжает и что снимается.
 */
describe('buildBookCopy', () => {
  it('даёт книге новую идентичность и название с суффиксом', () => {
    const source = makeBook({ title: 'Тихий дом' });
    const copy = buildBookCopy(source);

    expect(copy.id).not.toBe(source.id);
    expect(copy.title).toBe(`Тихий дом${BOOK_COPY_SUFFIX}`);
    expect(copy.schemaVersion).toBe(BOOK_SCHEMA_VERSION);
    expect(copy.createdAt).not.toBe(TEST_NOW);
    expect(copy.updatedAt).toBe(copy.createdAt);
  });

  it('переносит текст, Библию и стиль без изменений', () => {
    const chapter = makeChapter({ content: 'Он вошёл в дом.' });
    const source = makeBook({
      chapters: [chapter],
      entities: {
        characters: [
          {
            id: 'char-1',
            name: 'Иван',
            description: 'Главный герой',
            status: 'active',
          },
        ],
        locations: [],
        items: [],
        plotLines: [],
      },
      promptSetId: 'darkFantasy',
    });

    const copy = buildBookCopy(source);

    expect(copy.chapters).toHaveLength(1);
    expect(copy.chapters[0].content).toBe('Он вошёл в дом.');
    expect(copy.entities.characters[0].name).toBe('Иван');
    expect(copy.promptSetId).toBe(source.promptSetId);
    expect(copy.synopsis).toBe(source.synopsis);
    expect(copy.genre).toBe(source.genre);
  });

  it('снимает метки завершённости, черновика и провенанса тома', () => {
    const source = makeBook({
      completedAt: TEST_NOW,
      // Незавершённая настройка — полный черновик мастера (поля не важны: их
      // копия не получает, важно само наличие метки).
      wizardDraft: { version: 3, step: 2, savedAt: TEST_NOW, fields: {} as WizardDraftFields },
      seriesId: 'series-1',
      continuedFrom: { bookId: 'book-0', title: 'Начало' },
      summaries: { body: 'Итог книги', arcs: [], tail: [], updatedAt: TEST_NOW },
      dailyProgress: {
        day: '2026-12-16',
        startChars: 10,
        chapterStartChars: { 'ch-1': 10 },
      },
      dailyHistory: { '2026-12-15': 500 },
      dailyChapterHistory: { '2026-12-15': { 'ch-1': 500 } },
    });

    const copy = buildBookCopy(source);

    expect(copy.completedAt).toBeUndefined();
    expect(copy.wizardDraft).toBeUndefined();
    expect(copy.seriesId).toBeUndefined();
    expect(copy.continuedFrom).toBeUndefined();
    expect(copy.summaries).toBeUndefined();
    expect(copy.dailyProgress).toBeUndefined();
    expect(copy.dailyHistory).toBeUndefined();
    expect(copy.dailyChapterHistory).toBeUndefined();
  });

  it('счётчик версий равен реально скопированной цепочке', () => {
    const chain = [
      makeVersion({ id: 'v2' }),
      makeVersion({ id: 'v1' }),
      makeVersion({ id: 'v0', content: 'Первый текст.' }),
    ];
    const source = makeBook({
      chapters: [makeChapter({ contentHistory: chain, historyCount: chain.length })],
    });

    const copy = buildBookCopy(source);

    expect(copy.chapters[0].contentHistory).toHaveLength(3);
    expect(copy.chapters[0].historyCount).toBe(3);
  });

  it('хвост без полной цепочки не обещает потерянные срезы', () => {
    // В памяти только один срез, хотя в журнале их было три.
    const source = makeBook({
      chapters: [
        makeChapter({
          contentHistory: [makeVersion({ id: 'tail', content: 'Старый текст.' })],
          historyCount: 3,
        }),
      ],
    });

    const copy = buildBookCopy(source);

    expect(copy.chapters[0].historyCount).toBe(1);
  });

  it('не мутирует исходную книгу', () => {
    const source = makeBook({ completedAt: TEST_NOW, title: 'Исходник' });
    const copy = buildBookCopy(source);

    expect(source.title).toBe('Исходник');
    expect(source.completedAt).toBe(TEST_NOW);
    expect(copy).not.toBe(source);
  });
});
