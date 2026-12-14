import { describe, it, expect } from 'vitest';
import type { Book, BookStyleConfig } from '../../types/book';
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

  it('неполная карточка сцены — предупреждение структуры', () => {
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 1,
          plan: 'План.',
          content: 'Текст.',
          scenePlan: { goal: 'Цель', obstacle: 'Препятствие' },
        }),
      ],
    });
    const found = collectBookIssues(book).find(item => item.code === 'scene-card-gaps');
    expect(found?.layer).toBe('structure');
    expect(found?.severity).toBe('warning');
    expect(found?.action?.chapterId).toBe(book.chapters[0].id);
  });

  it('без карточки сцены причины нет: старые книги не ругаем', () => {
    const book = makeBook({ chapters: [makeChapter({ number: 1, plan: 'План.', content: 'Текст.' })] });
    expect(collectBookIssues(book).some(item => item.code === 'scene-card-gaps')).toBe(false);
  });

  it('расхождение ledger — предупреждение канона', () => {
    const book = makeBook({
      entities: {
        characters: [
          { id: 'a', name: 'Сомов', description: '', status: 'active' },
          { id: 'b', name: 'Дорн', description: '', status: 'active', inventory: ['it-1'] },
        ],
        locations: [],
        items: [
          {
            id: 'it-1',
            name: 'Копия входа',
            description: '',
            status: 'active',
            ownerId: 'a',
            lastUpdatedByChapter: 3,
          },
        ],
        plotLines: [],
      },
    });
    const found = collectBookIssues(book).find(item => item.code === 'ledger-conflict');
    expect(found?.layer).toBe('canon');
    expect(found?.severity).toBe('warning');
    expect(found?.detail).toContain('Копия входа');
  });

  it('нарушение жанрового обещания из ответа критика — предупреждение', () => {
    const critique = {
      pacingScore: 7,
      dialogueScore: 7,
      emotionalImpactScore: 7,
      analysisSummary: '',
      strengths: [],
      weaknesses: [],
      concreteSuggestions: [],
      genreFindings: [
        {
          check: 'улика появилась до разгадки',
          verdict: 'fail',
          evidence: 'Сомов находит письмо только в финале.',
        },
      ],
    };
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 1,
          plan: 'План.',
          content: 'Текст.',
          analysisPayload: { critic: JSON.stringify(critique), updatedAt: 1 },
        }),
      ],
    });
    const found = collectBookIssues(book).find(item => item.code === 'genre-promise-missed');
    expect(found?.severity).toBe('warning');
    expect(found?.detail).toContain('улика появилась до разгадки');
  });

  it('замечания критика не выдаются за свежие после правки текста', () => {
    const critique = {
      pacingScore: 7,
      dialogueScore: 7,
      emotionalImpactScore: 7,
      analysisSummary: '',
      strengths: [],
      weaknesses: [],
      concreteSuggestions: [],
      genreFindings: [{ check: 'улика', verdict: 'fail', evidence: 'старый текст' }],
    };
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 1,
          plan: 'План.',
          content: 'Новый текст.',
          contentUpdatedAt: 200,
          analysisPayload: {
            critic: JSON.stringify(critique),
            textUpdatedAt: 100,
            updatedAt: 100,
          },
        }),
      ],
    });
    expect(collectBookIssues(book).some(item => item.code === 'genre-promise-missed')).toBe(false);
  });

  it('предмет сцены у чужого героя — предупреждение канона', () => {
    const book = makeBook({
      entities: {
        characters: [
          { id: 'a', name: 'Сомов', description: '', status: 'active' },
          { id: 'b', name: 'Дорн', description: '', status: 'active' },
        ],
        locations: [],
        items: [
          { id: 'it-1', name: 'Копия входа', description: '', status: 'active', ownerId: 'b' },
        ],
        plotLines: [],
      },
      chapters: [
        makeChapter({
          number: 1,
          plan: 'План.',
          content: 'Текст.',
          scenePlan: { pov: 'Сомов', needs: 'Копию входа' },
        }),
      ],
    });
    const found = collectBookIssues(book).find(item => item.code === 'scene-needs-unavailable');
    expect(found?.layer).toBe('canon');
    expect(found?.detail).toContain('записан на «Дорн»');
  });

  it('дрейф голоса — подсказка стиля, а не ошибка канона', () => {
    const sample =
      'Он вошёл в комнату и остановился. Свет дрожал на воде, а ветер трогал стекло. Потом всё стихло, и он услышал шаги.';
    const long =
      'Он вошёл в комнату и сразу же принялся вспоминать всё, что случилось за последние годы, потому что память цеплялась за мелочи и не отпускала его, и он стоял, смотрел на воду за окном и думал о том, как странно устроена жизнь. '.repeat(
        6
      );
    const book = makeBook({
      styleConfig: {
        selectedAuthors: [],
        selectedGenres: [],
        voiceSample: sample,
      },
      chapters: [makeChapter({ number: 1, plan: 'План.', content: long })],
    });
    const found = collectBookIssues(book).find(item => item.code === 'voice-drift');
    expect(found?.layer).toBe('style');
    expect(found?.severity).toBe('warning');
    expect(found?.action?.kind).toBe('open-style-selector');
  });

  it('жанрово важное поле брифа пустое — мягкая рекомендация', () => {
    const book = makeBook({
      genre: 'Фэнтези',
      creativeBrief: {
        conflict: 'Сомов ищет копию.',
        arc: 'От бегства к принятию.',
        finale: 'Герой остаётся.',
      },
    });
    const found = collectBookIssues(book).find(item => item.code === 'genre-brief-gap');
    expect(found?.severity).toBe('info');
    expect(found?.detail).toContain('Механизм мира');
  });

  it('осиротевший комментарий виден как причина', () => {
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 1,
          plan: 'План.',
          content: 'Текст.',
          reviewComments: [
            {
              id: 'rc1',
              quote: 'Старая цитата.',
              start: 0,
              end: 14,
              severity: 'P1',
              status: 'open',
              source: 'critic',
              text: 'Клише.',
              orphaned: true,
              createdAt: 1,
            },
          ],
        }),
      ],
    });
    const found = collectBookIssues(book).find(item => item.code === 'review-comment-orphaned');
    expect(found?.severity).toBe('info');
    expect(found?.action?.chapterId).toBe(book.chapters[0].id);
  });
});

/**
 * «Стиль не задан» — про пустой `styleConfig` целиком, а не только про жанры
 * и манеры: тон, правила, «избегать», голос и свои образцы тоже уходят в промпт.
 */
describe('стиль книги', () => {
  const filledFields: Array<[string, Partial<BookStyleConfig>]> = [
    ['selectedGenres', { selectedGenres: ['Мистика'] }],
    ['selectedAuthors', { selectedAuthors: [{ authorName: 'Манера', weight: 100 }] }],
    ['customToneInstructions', { customToneInstructions: 'Без пафоса' }],
    ['styleRules', { styleRules: ['Короткие предложения'] }],
    ['styleAvoid', { styleAvoid: ['клише'] }],
    ['voiceSample', { voiceSample: 'Он вошёл и остановился. Свет дрожал на воде.' }],
    ['userQuotes', { userQuotes: { Манера: 'Образец фразы автора' } }],
  ];

  it.each(filledFields)('заполнено только %s — причины «Стиль не задан» нет', (_field, filled) => {
    const book = makeBook({
      styleConfig: { selectedGenres: [], selectedAuthors: [], ...filled },
      chapters: [makeChapter({ number: 1, plan: 'План.', content: 'Текст.' })],
    });
    expect(collectBookIssues(book).some(item => item.code === 'no-style')).toBe(false);
  });

  it('пустой styleConfig по-прежнему даёт причину', () => {
    const book = makeBook({
      styleConfig: { selectedGenres: [], selectedAuthors: [] },
      chapters: [makeChapter({ number: 1, plan: 'План.', content: 'Текст.' })],
    });
    const found = collectBookIssues(book).find(item => item.code === 'no-style');
    expect(found?.severity).toBe('warning');
  });

  it('одна гибкость манеры — ещё не заданный стиль', () => {
    const book = makeBook({
      styleConfig: { selectedGenres: [], selectedAuthors: [], styleVariance: 'strict' },
      chapters: [makeChapter({ number: 1, plan: 'План.', content: 'Текст.' })],
    });
    expect(collectBookIssues(book).some(item => item.code === 'no-style')).toBe(true);
  });

  it('пять потерявших цитату комментариев — «5 комментариев потеряли цитату»', () => {
    const book = makeBook({
      chapters: [
        makeChapter({
          number: 1,
          plan: 'План.',
          content: 'Текст.',
          reviewComments: Array.from({ length: 5 }, (_, index) => ({
            id: `rc-${index}`,
            quote: 'Старая цитата.',
            start: 0,
            end: 14,
            severity: 'P1' as const,
            status: 'open' as const,
            source: 'critic' as const,
            text: 'Клише.',
            orphaned: true,
            createdAt: 1,
          })),
        }),
      ],
    });
    const found = collectBookIssues(book).find(item => item.code === 'review-comment-orphaned');
    expect(found?.title).toContain('5 комментариев потеряли цитату');
  });
});

/**
 * Счётчик открытых линий в предупреждении — не локальный ноль: в финальном
 * томе серии открытая сквозная арка тоже долг финала, и заголовок «открыто: 0»
 * при ней читался бы как ложное «всё закрыто».
 */
describe('finale-open-lines: счётчик учитывает сквозные линии', () => {
  it('в финальном томе считает сквозную арку, а не только локальные', () => {
    const book = makeBook({
      generationConfig: { targetChapterCount: 1 } as Book['generationConfig'],
      chapters: [makeChapter({ number: 1, content: 'Финальный текст.' })],
      entities: {
        characters: [],
        locations: [],
        items: [],
        plotLines: [
          {
            id: 'p1',
            name: 'Сквозная арка',
            description: '',
            status: 'in_progress',
            importance: 'main',
            scope: 'series',
            canonFacts: [],
            details: '',
          },
        ],
      },
    });

    const found = collectBookIssues(book, {
      series: {
        seriesId: 's',
        position: 2,
        total: 2,
        isFinalVolume: true,
        openSeriesArcs: ['Сквозная арка'],
      },
    }).find(item => item.code === 'finale-open-lines');

    expect(found?.severity).toBe('warning');
    expect(found?.title).toBe('Финал написан, а линий открыто: 1 линия');
    expect(found?.title).not.toContain('0 линий');
  });
});
