import { describe, it, expect, beforeEach, vi } from 'vitest';
import { runContinuityChecker } from '../runner';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Book } from '../../types/book';
import { stubWebStorage } from '../../test/helpers/storage';

/**
 * Выключенные проверки непрерывности — это **пропуск**, а не успешная проверка.
 *
 * Флаг `skipped` ставит код, который знает настройки: если бы поле жило в
 * Zod-схеме, модель могла бы объявить себя пропущенной. Ниже — ранний выход без
 * обращения к провайдеру и обратный случай: локальная проверка включена, значит
 * этап выполняется и флага нет.
 */
function makeBook(): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис',
    createdAt: 0,
    updatedAt: 0,
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [
      {
        number: 1,
        title: 'Начало',
        plan: 'План первой главы',
        content: 'Текст первой главы.',
        wordCount: 3,
        status: 'draft',
      },
    ],
  } as unknown as Book;
}

beforeEach(() => {
  stubWebStorage();
  useSettingsStore.getState().setContinuityStructural(false);
  useSettingsStore.getState().setContinuityLlm(false);
});

describe('runContinuityChecker при выключенных проверках', () => {
  it('обе выключены — нейтральный результат с флагом skipped и без запроса', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const result = await runContinuityChecker(makeBook(), 'Текст первой главы.', 1);

    expect(result.skipped).toBe(true);
    expect(result.hasIssues).toBe(false);
    expect(result.issues).toEqual([]);
    // Сеть не трогали: этап не выполнялся.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('локальная проверка включена — этап выполняется, флага пропуска нет', async () => {
    useSettingsStore.getState().setContinuityStructural(true);

    const result = await runContinuityChecker(makeBook(), 'Текст первой главы.', 1);

    expect(result.skipped).toBeUndefined();
    expect(result.hasIssues).toBe(false);
  });
});
