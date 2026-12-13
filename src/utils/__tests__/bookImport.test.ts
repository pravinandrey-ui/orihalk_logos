import { describe, it, expect } from 'vitest';
import type { ExtractedEntityDiff } from '../../types/agent';
import type { Book } from '../../types/book';
import type { ImportIssue, ImportWindowResult } from '../../types/bookImport';
import { STYLE_NOTE_MAX } from '../../types/styleFeedback';
import type { ParsedManuscript } from '../manuscriptImport/types';
import {
  parseImportAnalystResponse,
  parseImportMetaResponse,
  normalizeImportedMeta,
} from '../bookImport/parse';
import { BookImportError } from '../bookImport/limits';
import { runHeuristicAnalysis } from '../bookImport/heuristics';
import { buildImportPayload } from '../bookImport/payload';
import { issueKey } from '../bookImport/issueDecisions';
import { buildImportedBook, mergeImportedDiffs } from '../bookImport/apply';
import { resolveBookImportChannel } from '../bookImport/channel';
import { fallbackMeta } from '../bookImport/prompts';

/**
 * Слой анализа импорта: разбор ответа модели, оффлайн-эвристика и сборка книги.
 *
 * Главная проверка здесь — провенанс: сущности из пачки должны быть «известны по
 * последнюю главу пачки», а журнал изменений — лежать в той же главе. Это то, что
 * делает импорт совместимым с обычным прогоном этапа «Мир».
 */

/** Пустой дифф: любое поле можно не указывать, но форма — полная. */
function emptyDiff(patch: Partial<ExtractedEntityDiff> = {}): ExtractedEntityDiff {
  return {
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
    ...patch,
  };
}

/** Новый персонаж в диффе: полная форма, чтобы слияние шло по-настоящему. */
function character(name: string) {
  return {
    name,
    description: 'Герой книги',
    status: 'active' as const,
    inventory: [],
    canonFacts: [],
    details: '',
    importance: 'main' as const,
    sourceQuote: '',
  };
}

const manuscript: ParsedManuscript = {
  format: 'txt',
  fileName: 'roman.txt',
  suggestedTitle: 'Тихий роман',
  chapters: [],
  markup: { paragraphs: [], marks: [] },
  warnings: [],
  bytes: 100,
  chars: 100,
};

function windowResult(index: number, chapterNumbers: number[], diff: ExtractedEntityDiff): ImportWindowResult {
  return {
    index,
    chapterNumbers,
    summaries: chapterNumbers.map(number => ({ number, summary: `Саммари ${number}` })),
    diff,
  };
}

describe('parseImportAnalystResponse', () => {
  it('принимает JSON в markdown-обёртке и чистит поля', () => {
    const raw = [
      '```json',
      JSON.stringify({
        chapterSummaries: [{ number: 1, summary: '  Герой   приходит в город. ' }],
        charactersToCreate: [{ name: 'Иван', canonFacts: ['Хромой', 'хромой'] }],
      }),
      '```',
    ].join('\n');

    const parsed = parseImportAnalystResponse(raw, [1, 2]);

    expect(parsed.summaries).toEqual([{ number: 1, summary: 'Герой приходит в город.' }]);
    expect(parsed.diff.charactersToCreate[0].canonFacts).toEqual(['Хромой']);
    expect(parsed.diff.locationsToCreate).toEqual([]);
  });

  it('отбрасывает саммари главы не из этой пачки', () => {
    const raw = JSON.stringify({
      chapterSummaries: [
        { number: 1, summary: 'Своё' },
        { number: 40, summary: 'Чужое' },
      ],
    });
    const parsed = parseImportAnalystResponse(raw, [1, 2]);
    expect(parsed.summaries.map(item => item.number)).toEqual([1]);
  });

  it('невалидный ответ — ошибка пачки, а не падение', () => {
    expect(() => parseImportAnalystResponse('не json', [1])).toThrow(BookImportError);
    // Терпимость схемы: неполный дифф — нормальный ответ, пустые поля допустимы.
    expect(() => parseImportAnalystResponse('{"summaryOfEvents":"ok"}', [1])).not.toThrow();
  });
});

describe('адресат ответа и замечания', () => {
  const windows = [
    { index: 0, chapterNumbers: [1, 2], chars: 100 },
    { index: 1, chapterNumbers: [3, 4], chars: 100 },
  ];

  function codeOf(run: () => void): string | null {
    try {
      run();
      return null;
    } catch (error: unknown) {
      return error instanceof BookImportError ? error.code : 'not-book-import';
    }
  }

  it('ответ по другому набору не принимается и называет ожидаемый набор', () => {
    const raw = JSON.stringify({
      chapterSummaries: [
        { number: 3, summary: 'Чужая глава' },
        { number: 4, summary: 'Тоже чужая' },
      ],
    });
    expect(codeOf(() => parseImportAnalystResponse(raw, [1, 2], { windows }))).toBe(
      'answer-mismatch'
    );
    expect(() => parseImportAnalystResponse(raw, [1, 2], { windows })).toThrow(/Набор 2/);
    expect(() => parseImportAnalystResponse(raw, [1, 2], { windows })).toThrow(/ждём главы 1–2/);
  });

  it('JSON метаданных на этапе набора — тот же отказ', () => {
    const raw = JSON.stringify({ title: 'Книга', genre: 'проза', synopsis: 'О чём-то.' });
    expect(codeOf(() => parseImportAnalystResponse(raw, [1, 2]))).toBe('answer-mismatch');
  });

  it('часть ожидаемых глав отсутствует — принимаем и называем номера', () => {
    const parsed = parseImportAnalystResponse(
      JSON.stringify({ chapterSummaries: [{ number: 1, summary: 'Своё' }] }),
      [1, 2]
    );
    expect(parsed.summaries.map(item => item.number)).toEqual([1]);
    expect(parsed.missingChapters).toEqual([2]);
  });

  it('замечания: только свои главы, дедуп и кламп длины', () => {
    const raw = JSON.stringify({
      issues: [
        {
          chapterNumber: 1,
          severity: 'logic',
          issue: '  Повтор   сцены ',
          quote: 'цитата',
          suggestion: 'я'.repeat(900),
        },
        { chapterNumber: 1, severity: 'logic', issue: 'повтор сцены' },
        { chapterNumber: 9, severity: 'fact', issue: 'чужая глава' },
        { chapterNumber: 2, severity: 'неизвестный тип', issue: 'Тип приводится к дефолту' },
      ],
    });
    const parsed = parseImportAnalystResponse(raw, [1, 2]);

    expect(parsed.issues).toHaveLength(2);
    expect(parsed.issues[0].suggestion.length).toBeLessThanOrEqual(600);
    expect(parsed.issues[1].chapterNumber).toBe(2);
    expect(parsed.issues[1].severity).toBe('logic');
  });

  it('ответ с разбором глав не принимается как метаданные', () => {
    const raw = JSON.stringify({ chapterSummaries: [{ number: 1, summary: 'Своё' }] });
    expect(codeOf(() => parseImportMetaResponse(raw, fallbackMeta('Книга')))).toBe(
      'answer-mismatch'
    );
  });
});

describe('normalizeImportedMeta', () => {
  it('берёт название из ответа и падает на фолбэк при пустом жанре', () => {
    const fallback = fallbackMeta('Черновик');
    const meta = normalizeImportedMeta({ title: 'Новое имя', genre: '' }, fallback);

    expect(meta.title).toBe('Новое имя');
    expect(meta.genre).toBe(fallback.genre);
    expect(meta.kind).toBe('book');
  });

  it('канонизирует жанр и обрезает синопсис', () => {
    const meta = parseImportMetaResponse(
      JSON.stringify({ title: 'Книга', genre: 'фэнтези', synopsis: 'а'.repeat(2000), kind: 'story' }),
      fallbackMeta('Книга')
    );

    expect(meta.genre.toLowerCase()).toContain('фэнтези');
    expect(meta.synopsis.length).toBeLessThanOrEqual(1200);
    expect(meta.kind).toBe('story');
  });
});

describe('runHeuristicAnalysis', () => {
  const chapters = [
    { title: 'Глава 1', text: 'Сегодня Мария пришла домой.\nВчера Мария ушла.' },
    { title: 'Глава 2', text: 'Утром Мария вернулась к реке.' },
  ];

  it('собирает метаданные и не создаёт ложных сущностей', () => {
    const result = runHeuristicAnalysis({ chapters, titleGuess: 'Тихий роман' });

    expect(result.meta.title).toBe('Тихий роман');
    expect(result.meta.kind).toBe('story');
    expect(result.diff.charactersToCreate).toEqual([]);
    expect(result.summaries).toHaveLength(2);
  });

  it('не считает «Тогда», «Мне», «Почему» персонажами', () => {
    const noisy = [
      { title: 'Глава 1', text: 'Тогда он сказал. Мне это не нравилось. Почему она ушла?' },
      { title: 'Глава 2', text: 'Тогда он вернулся. Мне было холодно. Почему она молчала?' },
    ];
    const result = runHeuristicAnalysis({ chapters: noisy, titleGuess: 'Шум' });
    expect(result.diff.charactersToCreate).toEqual([]);
  });
});

describe('сборка нагрузки и книги', () => {
  const chapters = [
    { title: 'Глава 1. Начало', text: 'Первый абзац текста главы.' },
    { title: 'Глава 2. Продолжение', text: 'Второй абзац текста главы.' },
  ];
  const results = [windowResult(0, [1, 2], emptyDiff({ charactersToCreate: [character('Иван')] }))];

  it('саммари попадают в главы, дифф — в последнюю главу пачки', () => {
    const payload = buildImportPayload({
      meta: fallbackMeta('Тихий роман'),
      chapters,
      results,
      manuscript,
      mode: 'fast',
      channel: 'heuristic',
    });

    expect(payload.diffs).toHaveLength(1);
    expect(payload.diffs[0].chapterNumber).toBe(2);
    expect(payload.chapters[0].summary).toBe('Саммари 1');
    expect(payload.importSource.chaptersAnalyzed).toBe(2);

    const book = buildImportedBook(payload);
    expect(book.chapters).toHaveLength(2);
    expect(book.chapters[1].entitiesChanged.length).toBeGreaterThan(0);
    expect(book.entities.characters[0].name).toBe('Иван');
    expect(book.entities.characters[0].lastUpdatedByChapter).toBe(2);
    expect(book.bibleActualizedThroughChapter).toBe(2);
    expect(book.importSource?.channel).toBe('heuristic');
  });

  it('пропущенная пачка не попадает в Библию и не считается в провенансе', () => {
    const skipped: ImportWindowResult = {
      ...windowResult(1, [3], emptyDiff()),
      summaries: [],
      skipped: true,
    };
    const payload = buildImportPayload({
      meta: fallbackMeta('Книга'),
      chapters: [...chapters, { title: 'Глава 3', text: 'Третий абзац.' }],
      results: [results[0], skipped],
      manuscript,
      mode: 'fast',
      channel: 'api',
      model: 'Тест · модель',
    });

    expect(payload.importSource.chaptersAnalyzed).toBe(2);
    expect(payload.importSource.model).toBe('Тест · модель');

    const merged = mergeImportedDiffs(payload.diffs, payload.chapters.length);
    expect(merged.actualizedThrough).toBe(2);
  });

  /**
   * Замечания аналитика уезжают в книгу заметками глав. Проверяется то, что
   * даёт провенанс и что нельзя увидеть в UI: номер главы, `origin`, тип в
   * тексте, обрезка и **якорь по факту текста** — иначе ревизор искал бы
   * фрагмент, которого нет, и «общее замечание» правило бы соседнюю сцену.
   */
  describe('замечания становятся заметками глав', () => {
    const anchored = [
      {
        title: 'Глава 1. Начало',
        text: 'Хозяин молчал: он ждал этого дня дольше, чем готов был признать.',
      },
      { title: 'Глава 2. Продолжение', text: 'Второй абзац текста главы.' },
    ];

    const ISSUE: ImportIssue = {
      chapterNumber: 1,
      severity: 'continuity',
      issue: 'Хозяин ждёт этого дня дольше, чем знаком с Марией.',
      quote: 'он ждал этого дня дольше, чем готов был признать',
      suggestion: 'Уточнить, когда они познакомились.',
    };

    function bookWith(
      issues: ImportIssue[],
      issueDecisions?: Record<string, 'book' | 'ignored'>
    ): Book {
      const results: ImportWindowResult[] = [
        { ...windowResult(0, [1, 2], emptyDiff()), issues },
      ];
      const payload = buildImportPayload({
        meta: fallbackMeta('Книга'),
        chapters: anchored,
        results,
        manuscript,
        mode: 'fast',
        channel: 'api',
        ...(issueDecisions ? { issueDecisions } : {}),
      });
      return buildImportedBook(payload);
    }

    it('замечание ложится в свою главу как заметка импорта с цитатой-якорем', () => {
      const book = bookWith([ISSUE]);
      const note = book.chapters[0].styleFeedback?.notes[0];

      expect(note?.origin).toBe('import');
      expect(note?.quote).toBe('он ждал этого дня дольше, чем готов был признать');
      // Тип замечания виден в тексте: заметка уходит в промпт текстом.
      expect(note?.text).toContain('нестыковка');
      expect(note?.text).toContain('правка: Уточнить, когда они познакомились.');
      // Вторая глава замечаний не получает.
      expect(book.chapters[1].styleFeedback).toBeUndefined();
      expect(book.importSource?.issuesCount).toBe(1);
    });

    it('цитата с расхождением не становится якорем — заметка ко всей главе', () => {
      const book = bookWith([{ ...ISSUE, quote: 'этой фразы в тексте нет' }]);
      const note = book.chapters[0].styleFeedback?.notes[0];

      expect(note?.origin).toBe('import');
      expect(note?.quote).toBeUndefined();
    });

    it('текст заметки обрезан по потолку заметки', () => {
      const book = bookWith([{ ...ISSUE, suggestion: 'Правка '.repeat(80) }]);
      const note = book.chapters[0].styleFeedback?.notes[0];

      expect(note!.text.length).toBeLessThanOrEqual(STYLE_NOTE_MAX);
    });

    it('повтор одного замечания дедуплицируется', () => {
      const book = bookWith([ISSUE, { ...ISSUE }]);

      expect(book.chapters[0].styleFeedback?.notes).toHaveLength(1);
    });

    it('без замечаний главы не получают поля styleFeedback', () => {
      const book = bookWith([]);

      expect(book.chapters[0].styleFeedback).toBeUndefined();
      expect(book.importSource?.issuesCount).toBeUndefined();
    });

    it('игнорированное замечание в книгу не уезжает, а провенанс считает доставленные', () => {
      const second: ImportIssue = {
        chapterNumber: 2,
        severity: 'logic',
        issue: 'Вторая глава не отвечает на вопрос первой.',
        quote: '',
        suggestion: '',
      };
      const book = bookWith([ISSUE, second], { [issueKey(ISSUE)]: 'ignored' });

      // Принятое стало заметкой, игнорированное — нет и заметки не создало.
      expect(book.chapters[0].styleFeedback).toBeUndefined();
      expect(book.chapters[1].styleFeedback?.notes).toHaveLength(1);
      // Провенанс честный: в книгу уехало ровно одно замечание.
      expect(book.importSource?.issuesCount).toBe(1);
    });

    it('если игнорировано всё, провенанс не обещает замечаний', () => {
      const book = bookWith([ISSUE], { [issueKey(ISSUE)]: 'ignored' });

      expect(book.chapters[0].styleFeedback).toBeUndefined();
      expect(book.importSource?.issuesCount).toBeUndefined();
    });

    it('решение по умолчанию — «в книгу»: без записей в решениях доставляются все', () => {
      const book = bookWith([ISSUE, ISSUE], { 'чужой ключ': 'ignored' });

      expect(book.chapters[0].styleFeedback?.notes).toHaveLength(1);
      expect(book.importSource?.issuesCount).toBe(1);
    });
  });

  it('пустой дифф — валидный результат: главы есть, Библия пуста', () => {
    const payload = buildImportPayload({
      meta: fallbackMeta('Книга'),
      chapters,
      results: [windowResult(0, [1, 2], emptyDiff())],
      manuscript,
      mode: 'fast',
      channel: 'heuristic',
    });
    const book = buildImportedBook(payload);

    expect(book.chapters).toHaveLength(2);
    expect(book.entities.characters).toHaveLength(0);
    expect(book.bibleActualizedThroughChapter).toBeUndefined();
    expect(book.bibleUpdatedAt).toBeUndefined();
  });
});

describe('resolveBookImportChannel', () => {
  it('без сохранённого выбора: API при ключе, эвристика без него', () => {
    expect(resolveBookImportChannel(null, true)).toBe('api');
    expect(resolveBookImportChannel(null, false)).toBe('heuristic');
    expect(resolveBookImportChannel(undefined, true)).toBe('api');
  });

  it('уважает сохранённую эвристику и внешний чат', () => {
    expect(resolveBookImportChannel('heuristic', true)).toBe('heuristic');
    expect(resolveBookImportChannel('heuristic', false)).toBe('heuristic');
    expect(resolveBookImportChannel('external', true)).toBe('external');
  });

  it('сохранённый API без ключа сводит к внешнему чату', () => {
    expect(resolveBookImportChannel('api', true)).toBe('api');
    expect(resolveBookImportChannel('api', false)).toBe('external');
  });

  it('сессия рабочей зоны сильнее сохранённой привычки', () => {
    // «Работаю через чат» перебивает прошлый выбор, но привычка не стирается:
    // при сессии «Пайплайн» она снова в силе.
    expect(resolveBookImportChannel('api', true, 'external')).toBe('external');
    expect(resolveBookImportChannel('heuristic', true, 'external')).toBe('external');
    expect(resolveBookImportChannel(null, false, 'external')).toBe('external');
  });

  it('«API» в сессии без ключа не обещает API', () => {
    expect(resolveBookImportChannel(null, false, 'api')).toBe('external');
    expect(resolveBookImportChannel('heuristic', true, 'api')).toBe('api');
  });

  it('«Пайплайн» в сессии — это «как настроено»', () => {
    expect(resolveBookImportChannel('external', true, 'pipeline')).toBe('external');
    expect(resolveBookImportChannel('heuristic', true, 'pipeline')).toBe('heuristic');
    expect(resolveBookImportChannel(null, false, 'pipeline')).toBe('heuristic');
  });
});
