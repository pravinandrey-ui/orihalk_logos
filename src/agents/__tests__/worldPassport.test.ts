/**
 * Паспорт главы из задачи «Мира» (§D).
 *
 * Три обещания, которые держит этот тест:
 *  1. паспорт из того же ответа разбирается и обрезается по числу идей;
 *  2. кривой или пустой паспорт не бросает и не отменяет дифф канона;
 *  3. при выключенной настройке `metaAfterProse` «Мир» паспорт не запрашивает —
 *     иначе платили бы токенами за поле, которое никто не запишет.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ExtractedEntityDiffSchema } from '../schemas';
import { buildEntityExtractorUserPrompt, enforceSourceQuotes, readWorldPassport } from '../runner';
import { setEditorPref } from '../../utils/uiPrefs';
import { normalizeIdeasCount, resolveIdeasCount } from '../../utils/generationPrefs';
import { stubWebStorage } from '../../test/helpers/storage';
import type { Book } from '../../types/book';
import type { ExtractedEntityDiff } from '../../types/agent';

function makeBook(): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис истории',
    createdAt: 0,
    updatedAt: 0,
    targetAudience: { age: 'adult', readerExpectation: 'Динамичный сюжет' },
    styleConfig: {
      selectedAuthors: [],
      selectedGenres: ['Фэнтези'],
      customToneInstructions: '',
      userQuotes: {},
    },
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        id: 'ch1',
        number: 1,
        title: 'Начало',
        plan: 'План первой главы',
        content: 'Ария вошла в лес и услышала вой.',
        wordCount: 8,
        status: 'draft',
      },
    ],
  } as unknown as Book;
}

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readWorldPassport: паспорт из ответа «Мира»', () => {
  it('читает название, итог и идеи из того же диффа', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      summaryOfEvents: 'Ария входит в лес.',
      chapterTitle: '  Вой в лесу  ',
      chapterSummary: 'Ария слышит вой и идёт на него.  ',
      continuationSuggestions: ['  встретить волка ', 'найти хижину'],
    });

    const meta = readWorldPassport(diff);

    expect(meta).not.toBeNull();
    expect(meta!.title).toBe('Вой в лесу');
    expect(meta!.summary).toBe('Ария слышит вой и идёт на него.');
    expect(meta!.suggestions).toEqual(['встретить волка', 'найти хижину']);
  });

  it('обрезает идеи по заказанному числу, а не по длине ответа', () => {
    const count = normalizeIdeasCount(resolveIdeasCount());
    const diff = ExtractedEntityDiffSchema.parse({
      chapterSummary: 'Итог главы.',
      continuationSuggestions: Array.from({ length: count + 5 }, (_, i) => `идея ${i + 1}`),
    });

    expect(readWorldPassport(diff)!.suggestions).toHaveLength(count);
  });

  it('пустой паспорт — null, а не пустые поля в главе', () => {
    const diff = ExtractedEntityDiffSchema.parse({ chapterTitle: '   ', chapterSummary: '' });

    expect(readWorldPassport(diff)).toBeNull();
  });

  it('кривой паспорт не бросает: дифф применяется без него', () => {
    // Поле пришло не массивом, а строкой; `normalizeChapterMeta` упал бы на
    // `.map` — но наружу ошибка не выходит, только «паспорта нет».
    const broken = {
      continuationSuggestions: 'встретить волка',
      chapterTitle: 'Вой',
    } as unknown as ExtractedEntityDiff;

    expect(() => readWorldPassport(broken)).not.toThrow();
    expect(readWorldPassport(broken)).toBeNull();
  });

  it('проверка цитат паспорт не трогает', () => {
    const diff = ExtractedEntityDiffSchema.parse({
      chapterTitle: 'Вой в лесу',
      chapterSummary: 'Ария слышит вой.',
      continuationSuggestions: ['встретить волка'],
      // Запись без цитаты отбрасывается — паспорт при этом остаётся.
      charactersToCreate: [{ name: 'Волк' }],
    });

    const { diff: kept, rejected } = enforceSourceQuotes(diff, 'Ария вошла в лес и услышала вой.');

    expect(rejected).toHaveLength(1);
    expect(kept.charactersToCreate).toHaveLength(0);
    expect(readWorldPassport(kept)!.title).toBe('Вой в лесу');
    expect(readWorldPassport(kept)!.suggestions).toEqual(['встретить волка']);
  });
});

describe('промпт «Мира»: паспорт по настройке', () => {
  it('при включённой настройке просит паспорт и число идей — в user-блоке', () => {
    setEditorPref('metaAfterProse', true);
    const prompt = buildEntityExtractorUserPrompt(makeBook(), 'Текст главы.', 1);

    expect(prompt).toContain('[ПЛАН ГЛАВЫ]');
    expect(prompt).toContain('План первой главы');
    expect(prompt).toContain('"chapterTitle"');
    expect(prompt).toContain('"chapterSummary"');
    expect(prompt).toMatch(/ровно \d+ идей продолжения/);
  });

  it('при выключенной настройке говорит, что паспорт не запрашивается', () => {
    setEditorPref('metaAfterProse', false);
    const prompt = buildEntityExtractorUserPrompt(makeBook(), 'Текст главы.', 1);

    expect(prompt).toContain('Паспорт главы не запрашивается');
    expect(prompt).not.toMatch(/ровно \d+ идей продолжения/);
  });
});
