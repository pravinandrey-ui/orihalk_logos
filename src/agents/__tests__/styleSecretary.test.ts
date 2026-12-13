import { describe, it, expect } from 'vitest';
import type { Book, Chapter } from '../../types/book';
import { makeBook as makeBookFixture, makeChapter } from '../../test/factories';
import { STYLE_RULE_MAX, type ChapterStyleFeedback } from '../../types/styleFeedback';
import {
  buildStyleSecretaryUserPrompt,
  deterministicStyleCandidates,
  isRuleAlreadyInBook,
  normalizeStyleSecretaryResult,
  STYLE_SECRETARY_AVOID_MAX,
  STYLE_SECRETARY_RULES_MAX,
} from '../runner/styleAgents';

const QUOTE = 'Тьма сгущалась над лесом, и фонарь погас.';

function feedback(): ChapterStyleFeedback {
  return {
    marks: [
      { id: 'm1', verdict: 'good', quote: 'Ветер срывал слова', note: 'ритм через действие', createdAt: 0 },
      { id: 'm2', verdict: 'bad', quote: QUOTE, note: 'штамп финала', createdAt: 0 },
    ],
    notes: [{ id: 'n1', text: 'Больше действия в диалогах', createdAt: 0 }],
  };
}

function makeBook(feedbackValue: ChapterStyleFeedback): Book {
  const chapter: Chapter = makeChapter({
    id: 'ch1',
    number: 1,
    title: 'Начало',
    plan: 'План',
    content: `${QUOTE} Потом всё стихло.`,
    styleFeedback: feedbackValue,
  });
  return makeBookFixture({
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис',
    chapters: [chapter],
    styleConfig: {
      selectedAuthors: [],
      selectedGenres: ['Фэнтези'],
      styleRules: ['Держи темп сцены'],
      styleAvoid: [],
    },
  });
}

describe('deterministicStyleCandidates', () => {
  it('правила берёт из заметок, «избегать» — из «почему» плохих меток', () => {
    const result = deterministicStyleCandidates(feedback());
    expect(result.rules).toEqual(['Больше действия в диалогах']);
    expect(result.avoid).toEqual(['штамп финала']);
  });

  it('удачные метки и метки без «почему» ничего не дают', () => {
    const result = deterministicStyleCandidates({
      marks: [{ id: 'g', verdict: 'good', quote: 'Ветер срывал слова', createdAt: 0 }],
      notes: [],
    });
    expect(result).toEqual({ rules: [], avoid: [] });
  });
});

describe('normalizeStyleSecretaryResult', () => {
  it('обрезает длину пункта и не трогает короткие', () => {
    const result = normalizeStyleSecretaryResult(
      { rules: ['Держи темп сцены', `${'слово '.repeat(100)}`], avoid: [] },
      feedback()
    );

    expect(result.rules[0]).toBe('Держи темп сцены');
    expect(result.rules[1].length).toBeLessThanOrEqual(STYLE_RULE_MAX);
  });

  it('отбрасывает пересказ цитаты: правило — оператор, а не фрагмент', () => {
    const result = normalizeStyleSecretaryResult(
      { rules: ['Тьма сгущалась над лесом и фонарь погас'], avoid: [] },
      feedback()
    );
    expect(result.rules).toEqual([]);
  });

  it('отбрасывает кандидата в кавычках', () => {
    const result = normalizeStyleSecretaryResult(
      { rules: ['«финал сценой тьма сгущалась»'], avoid: [] },
      feedback()
    );
    expect(result.rules).toEqual([]);
  });

  it('дедупит кандидатов и держит лимиты', () => {
    const many = Array.from({ length: 10 }, (_, i) => `оператор номер ${i}`);
    const result = normalizeStyleSecretaryResult(
      { rules: [many[0], many[0], ...many], avoid: many },
      feedback()
    );

    expect(result.rules).toHaveLength(STYLE_SECRETARY_RULES_MAX);
    expect(result.avoid).toHaveLength(STYLE_SECRETARY_AVOID_MAX);
    expect(new Set(result.rules).size).toBe(result.rules.length);
  });

  it('не повторяет уже записанные правила книги', () => {
    const result = normalizeStyleSecretaryResult(
      { rules: ['держи темп сцены', 'Меньше пафоса'], avoid: [] },
      feedback(),
      { rules: ['Держи темп сцены'], avoid: [] }
    );
    expect(result.rules).toEqual(['Меньше пафоса']);
  });

  it('пустой ответ остаётся пустым', () => {
    expect(normalizeStyleSecretaryResult({ rules: [], avoid: [] }, feedback())).toEqual({
      rules: [],
      avoid: [],
    });
  });
});

describe('buildStyleSecretaryUserPrompt', () => {
  it('передаёт текст главы, метки, заметки и действующие правила', () => {
    const book = makeBook(feedback());
    const prompt = buildStyleSecretaryUserPrompt(book, book.chapters[0]);

    expect(prompt).toContain('[ТЕКСТ ГЛАВЫ]');
    expect(prompt).toContain('[МЕТКИ АВТОРА]');
    expect(prompt).toContain('ТАК ХОРОШО');
    expect(prompt).toContain('ТАК ПЛОХО');
    expect(prompt).toContain('штамп финала');
    expect(prompt).toContain('[ЗАМЕТКИ АВТОРА К СТИЛЮ]');
    expect(prompt).toContain('Больше действия в диалогах');
    expect(prompt).toContain('[УЖЕ В СТИЛЕ КНИГИ]');
    expect(prompt).toContain('Держи темп сцены');
  });
});

describe('isRuleAlreadyInBook', () => {
  it('различает правила и «избегать»', () => {
    const config = makeBook(feedback()).styleConfig;
    expect(isRuleAlreadyInBook(config, 'rules', 'держи   темп сцены')).toBe(true);
    expect(isRuleAlreadyInBook(config, 'avoid', 'Держи темп сцены')).toBe(false);
  });
});
