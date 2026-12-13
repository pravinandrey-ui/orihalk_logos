import { beforeEach, describe, expect, it } from 'vitest';
import { useBookImportStore } from '../useBookImportStore';
import { META_WINDOW } from '../../utils/bookImport/labels';
import type { ImportIssue } from '../../types/bookImport';

/**
 * Шаг «Анализ»: просмотр наборов и системный «Паспорт книги».
 *
 * «Паспорт книги» — синтетический набор (`META_WINDOW = -1`): в `state.windows`
 * он не попадает, иначе планировщик пачек, стоимость и провенанс посчитали бы
 * его главой. Здесь проверяется только адресация панели и решения по замечаниям.
 */

const window = (index: number) => ({ index, chapterNumbers: [index + 1], chars: 100 });

const issue = (patch: Partial<ImportIssue> = {}): ImportIssue => ({
  chapterNumber: 1,
  severity: 'logic',
  issue: 'Мария не помнит дорогу.',
  quote: '',
  suggestion: '',
  ...patch,
});

beforeEach(() => {
  useBookImportStore.setState({
    windows: [],
    results: [],
    issueDecisions: {},
    activeWindow: 0,
    meta: null,
    status: 'idle',
    channel: 'external',
  });
});

describe('focusWindow', () => {
  it('принимает адрес «Паспорта книги» (-1)', () => {
    useBookImportStore.getState().startAnalysis([window(0), window(1)]);
    useBookImportStore.getState().focusWindow(META_WINDOW);

    expect(useBookImportStore.getState().activeWindow).toBe(META_WINDOW);
  });

  it('не переключается на несуществующий набор', () => {
    useBookImportStore.getState().startAnalysis([window(0)]);
    useBookImportStore.getState().focusWindow(7);

    expect(useBookImportStore.getState().activeWindow).toBe(0);
  });
});

describe('addResult', () => {
  it('после последнего набора панель сама переходит на паспорт книги', () => {
    useBookImportStore.getState().startAnalysis([window(0)]);
    useBookImportStore.getState().addResult({
      index: 0,
      chapterNumbers: [1],
      summaries: [],
      diff: {
        summaryOfEvents: '',
        emotionalScore: 0,
        charactersToCreate: [],
        charactersToUpdate: [],
        locationsToCreate: [],
        locationsToUpdate: [],
        itemsToCreate: [],
        itemsToUpdate: [],
        plotLinesToCreate: [],
        plotLinesToUpdate: [],
      },
    });

    expect(useBookImportStore.getState().activeWindow).toBe(META_WINDOW);
  });

  it('промежуточный набор переключает на следующий, а не на паспорт', () => {
    useBookImportStore.getState().startAnalysis([window(0), window(1)]);
    useBookImportStore.getState().addResult({
      index: 0,
      chapterNumbers: [1],
      summaries: [],
      diff: {
        summaryOfEvents: '',
        emotionalScore: 0,
        charactersToCreate: [],
        charactersToUpdate: [],
        locationsToCreate: [],
        locationsToUpdate: [],
        itemsToCreate: [],
        itemsToUpdate: [],
        plotLinesToCreate: [],
        plotLinesToUpdate: [],
      },
    });

    expect(useBookImportStore.getState().activeWindow).toBe(1);
  });
});

describe('решения по замечаниям', () => {
  it('по умолчанию замечание едет в книгу, решения пусты', () => {
    useBookImportStore.getState().startAnalysis([window(0)]);
    expect(useBookImportStore.getState().issueDecisions).toEqual({});
  });

  it('решение записывается по ключу замечания и не теряет соседние', () => {
    const first = issue();
    const second = issue({ chapterNumber: 2, issue: 'Хозяин ждёт дольше, чем знаком.' });

    useBookImportStore.getState().decideIssue(first, 'ignored');
    useBookImportStore.getState().decideIssue(second, 'book');

    const decisions = useBookImportStore.getState().issueDecisions;
    expect(Object.values(decisions)).toEqual(['ignored', 'book']);
    expect(Object.keys(decisions)).toHaveLength(2);
  });

  it('новый разбор начинается без прошлых решений', () => {
    useBookImportStore.getState().decideIssue(issue(), 'ignored');
    useBookImportStore.getState().startAnalysis([window(0)]);

    expect(useBookImportStore.getState().issueDecisions).toEqual({});
  });
});
