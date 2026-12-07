import { describe, it, expect } from 'vitest';
import type { Book } from '../../types/book';
import type { ChapterAnalysis } from '../../types/analysis';
import { TEST_NOW, makeBook, makeChapter } from '../../test/factories';
import {
  groupIssues,
  sortIssues,
  systemicCount,
  withSystemic,
  type BookIssue,
} from '../bookIssue';
import { collectBookIssues } from '../bookDiagnostics';

/**
 * Реестр причин.
 *
 * Ключевые обещания: сбор не бросает на битой книге, системные причины идут
 * первыми, а числа в текстах согласованы со словом.
 */

function issue(overrides: Partial<BookIssue> = {}): BookIssue {
  return {
    code: 'chapter-out-of-range',
    layer: 'volume',
    severity: 'warning',
    certainty: 'fact',
    title: 'Глава вне коридора',
    occurrences: 1,
    systemic: false,
    ...overrides,
  };
}

describe('sortIssues', () => {
  it('порядок: системные → severity → достоверность → номер главы', () => {
    const sorted = sortIssues([
      issue({ chapterNumber: 2 }),
      issue({ severity: 'critical', chapterNumber: 3 }),
      issue({ chapterNumber: 1, systemic: true }),
      issue({ certainty: 'likely', chapterNumber: 1 }),
    ]);
    expect(sorted.map(item => [item.systemic, item.severity, item.certainty, item.chapterNumber])).toEqual([
      [true, 'warning', 'fact', 1],
      [false, 'critical', 'fact', 3],
      [false, 'warning', 'fact', 2],
      [false, 'warning', 'likely', 1],
    ]);
  });

  it('группы идут по слоям и пустые не выводятся', () => {
    const groups = groupIssues([issue({ layer: 'technical' }), issue({ layer: 'idea' })]);
    expect(groups.map(group => group.layer)).toEqual(['idea', 'technical']);
    expect(groups.every(group => group.issues.length > 0)).toBe(true);
  });
});

describe('withSystemic', () => {
  it('доля глав ≥ 60% при 3+ написанных — причина системная', () => {
    const [systemic] = withSystemic([issue({ occurrences: 2 })], 3);
    const [local] = withSystemic([issue({ occurrences: 1 })], 3);
    expect(systemic.systemic).toBe(true);
    expect(local.systemic).toBe(false);
    expect(systemicCount([systemic, local])).toBe(1);
  });

  it('на двух главах системных выводов нет', () => {
    expect(withSystemic([issue({ occurrences: 2 })], 2)[0].systemic).toBe(false);
  });
});

describe('collectBookIssues', () => {
  it('находит главу с текстом без плана', () => {
    const book = makeBook({
      chapters: [makeChapter({ number: 1, content: 'Текст главы.', plan: '' })],
    });
    const codes = collectBookIssues(book).map(item => item.code);
    expect(codes).toContain('chapter-without-plan');
  });

  it('план без текста — подсказка, а не тревога', () => {
    const book = makeBook({
      chapters: [makeChapter({ number: 1, content: '', plan: 'План главы.' })],
    });
    const found = collectBookIssues(book).find(item => item.code === 'chapter-plan-no-text');
    expect(found?.severity).toBe('info');
  });

  it('причина на главу не схлопывается: своя запись на каждый номер', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ number: 1, content: 'Первый текст.', plan: '' }),
        makeChapter({ number: 2, content: 'Второй текст.', plan: '' }),
      ],
    });
    const rows = collectBookIssues(book).filter(item => item.code === 'chapter-without-plan');
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.chapterNumber)).toEqual([1, 2]);
  });

  it('не бросает на книге без глав', () => {
    const book: Book = makeBook({ chapters: [] });
    expect(() => collectBookIssues(book)).not.toThrow();
    expect(Array.isArray(collectBookIssues(book))).toBe(true);
  });

  it('несёт только счётчик замечаний пайплайна, а не их тексты', () => {
    const book = makeBook({ chapters: [makeChapter({ content: 'Текст главы.' })] });
    const found = collectBookIssues(book, {
      pipeline: { errors: 2, warnings: 1, stageLabels: ['Правка стиля', 'Мир'] },
    }).find(item => item.code === 'pipeline-health');
    expect(found?.severity).toBe('critical');
    expect(found?.detail).toContain('Правка стиля');
  });

  /**
   * Граф повествования — тоже структура книги: цикл ломает порядок чтения, и
   * автор обязан увидеть это в реестре причин, а не догадаться по номерам глав.
   */
  it('цикл в графе повествования — причина слоя структуры', () => {
    const book = makeBook({
      chapters: [
        makeChapter({ id: 'a', number: 1, predecessorIds: ['c'] }),
        makeChapter({ id: 'b', number: 2, predecessorIds: ['a'] }),
        makeChapter({ id: 'c', number: 3, predecessorIds: ['b'] }),
      ],
    });
    const found = collectBookIssues(book).find(item => item.code === 'narrative-graph');
    expect(found?.layer).toBe('structure');
    expect(found?.severity).toBe('warning');
  });

  it('у линейной книги причины про граф нет', () => {
    const book = makeBook({ chapters: [makeChapter({ number: 1, content: 'Текст.' })] });
    expect(collectBookIssues(book).some(item => item.code === 'narrative-graph')).toBe(false);
  });

  it('заголовок причины главы объясняет, что делать и почему это важно', () => {
    const book = makeBook({
      chapters: [makeChapter({ number: 1, content: 'Текст главы.', plan: '' })],
    });
    const found = collectBookIssues(book).find(item => item.code === 'chapter-without-plan');
    expect(found?.detail).toBeTruthy();
    expect(found?.action?.label).toBe('Открыть главу');
  });
});

/**
 * Числа в текстах причин идут через `countLabel`: «1 глава», а не «1 глав».
 * Ошибка здесь читается сразу — на бейдже рабочей зоны и в реестре.
 */
describe('число ↔ слово в причинах', () => {
  it('сбой API в единственном числе — «1 запись»', () => {
    const found = collectBookIssues(makeBook(), { failedRequests: 1 }).find(
      item => item.code === 'api-errors'
    );
    expect(found?.title).toBe('Сбои API в журнале: 1 запись');
  });

  it('одна глава без оценки — «1 глава»', () => {
    const analysis: ChapterAnalysis = {
      composite: 70,
      pacing: 60,
      dialogue: 50,
      emotional: 40,
      at: TEST_NOW,
      agentId: 'critic',
    };
    const book = makeBook({
      chapters: [
        makeChapter({ number: 1, content: 'Первый текст.', analysis }),
        makeChapter({ number: 2, content: 'Второй текст.', analysis }),
        makeChapter({ number: 3, content: 'Третий текст.' }),
      ],
    });
    const found = collectBookIssues(book).find(item => item.code === 'analysis-missing');
    expect(found?.title).toBe('Без оценки анализа: 1 глава');
  });
});

/**
 * План завершения ↔ факт: причина слоя канона. Дрейф считается на чтении
 * (`utils/finaleProgress`), поэтому правка руками видна так же, как прогон.
 */
describe('дрейф плана завершения', () => {
  function bookWithDrift(content = 'Глава вышла без развязки.') {
    return makeBook({
      chapters: [
        makeChapter({ id: 'c1', number: 1, content: 'Первая глава.' }),
        makeChapter({ id: 'c2', number: 2, content }),
      ],
      entities: {
        characters: [],
        locations: [],
        items: [],
        plotLines: [
          {
            id: 'p1',
            name: 'Главный конфликт',
            description: '',
            status: 'in_progress',
            importance: 'main',
            canonFacts: [],
            details: '',
          },
        ],
      },
      finaleConfig: {
        mode: 'closed',
        lastPlan: {
          mode: 'closed',
          completeness: 40,
          verdict: 'Линии открыты.',
          suggestions: [],
          threads: [],
          chapters: [
            {
              number: 2,
              title: 'Развязка',
              plan: 'Герой отдаёт артефакт.',
              closes: ['Главный конфликт'],
              kind: 'existing',
            },
          ],
          chapterCountDelta: 0,
        },
      },
    });
  }

  it('назначенное закрытие, которого не случилось, — причина канона', () => {
    const found = collectBookIssues(bookWithDrift()).find(
      item => item.code === 'finale-plan-drift'
    );

    expect(found?.layer).toBe('canon');
    expect(found?.severity).toBe('critical');
    expect(found?.detail).toContain('Глава 2 не закрыла линию «Главный конфликт»');
    expect(found?.action?.chapterId).toBe('c2');
  });

  it('без дрейфа причины нет', () => {
    const book = bookWithDrift();
    book.entities.plotLines = [];
    expect(collectBookIssues(book).some(item => item.code === 'finale-plan-drift')).toBe(false);
  });
});
