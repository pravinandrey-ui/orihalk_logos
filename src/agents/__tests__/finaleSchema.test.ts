import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { FinaleAuditResultSchema, FinalePlanResultSchema } from '../schemas';
import { getMetaAgentDefaults } from '../prompts/defaults';
import { Book, Chapter } from '../../types/book';
import { PlotLine } from '../../types/entities';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function chapter(number: number): Chapter {
  return {
    id: `chapter-${number}`,
    number,
    title: `Глава ${number}`,
    plan: '',
    content: '',
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  };
}

function plotLine(name: string, status: PlotLine['status']): PlotLine {
  return {
    id: `plot-${name}`,
    name,
    description: '',
    status,
    arc: '',
    importance: 'main',
    canonFacts: [],
    details: [],
  } as unknown as PlotLine;
}

/** Книга с двумя главами и заданными сюжетными линиями. */
function makeBook(lines: PlotLine[], channel: 'pipeline' | 'external' = 'pipeline'): Book {
  return {
    id: 'book-1',
    title: 'Книга',
    genre: 'Проза',
    synopsis: '',
    chapters: [chapter(1), chapter(2)],
    entities: { characters: [], locations: [], items: [], plotLines: lines },
    createdAt: 0,
    updatedAt: 0,
    favorite: false,
    generationConfig: { targetChapterCount: 2, channel },
    styleConfig: {},
  } as unknown as Book;
}

describe('FinalePlanResultSchema', () => {
  it('переживает отсутствие опциональных полей', () => {
    const parsed = FinalePlanResultSchema.parse({});
    expect(parsed.mode).toBe('hybrid');
    expect(parsed.completeness).toBe(0);
    expect(parsed.verdict).toBe('');
    expect(parsed.suggestions).toEqual([]);
    expect(parsed.threads).toEqual([]);
    expect(parsed.chapters).toEqual([]);
    expect(parsed.chapterCountDelta).toBe(0);
  });

  it('заполняет дефолты внутри вложенных линий и глав', () => {
    const parsed = FinalePlanResultSchema.parse({
      mode: 'closed',
      threads: [{ name: 'Главный конфликт' }],
      chapters: [{ plan: 'Закрываем линию.' }],
    });

    expect(parsed.threads[0].verdict).toBe('to_close');
    expect(parsed.threads[0].status).toBe('');
    expect(parsed.chapters[0].number).toBe(0);
    expect(parsed.chapters[0].kind).toBe('existing');
    expect(parsed.chapters[0].closes).toEqual([]);
  });

  it('отклоняет неизвестный режим финала', () => {
    // Невалидный `mode` не проходит enum — `runFinalizer` ловит ошибку и
    // отдаёт детерминированный фолбэк.
    expect(FinalePlanResultSchema.safeParse({ mode: 'epic' }).success).toBe(false);
  });
});

describe('FinaleAuditResultSchema', () => {
  it('переживает отсутствие опциональных полей', () => {
    const parsed = FinaleAuditResultSchema.parse({});
    expect(parsed.closedCount).toBe(0);
    expect(parsed.openThreads).toEqual([]);
    expect(parsed.risks).toEqual([]);
    expect(parsed.logicalScore).toBe(100);
    expect(parsed.verdict).toBe('');
    expect(parsed.passed).toBe(false);
  });

  it('принимает полный отчёт аудитора', () => {
    const parsed = FinaleAuditResultSchema.parse({
      closedCount: 3,
      openThreads: [{ name: 'Задел', status: 'planned', verdict: 'intentionally_open' }],
      risks: [
        {
          severity: 'warning',
          issue: 'Лишний крючок',
          entityName: 'Задел',
          explanation: 'Открыт сверх допуска.',
          suggestion: 'Закрыть линию.',
        },
      ],
      logicalScore: 72,
      verdict: 'Финал почти готов.',
      passed: false,
    });

    expect(parsed.openThreads[0].verdict).toBe('intentionally_open');
    expect(parsed.risks[0].severity).toBe('warning');
    expect(parsed.logicalScore).toBe(72);
  });
});

describe('мета-агенты финализации', () => {
  it('финализатор и аудитор зарегистрированы с JSON-форматом и ролью', () => {
    const defaults = getMetaAgentDefaults();
    expect(defaults.finalizer.responseFormat).toBe('json');
    expect(defaults.finaleAuditor.responseFormat).toBe('json');
    expect(defaults.finalizer.systemPrompt).toContain('[РОЛЬ]');
    expect(defaults.finaleAuditor.systemPrompt).toContain('[РОЛЬ]');
  });

  it('финализатор вне ИИ-канала отдаёт детерминированный план вместо вызова модели', async () => {
    const { runFinalizer } = await import('../runner');
    const book = makeBook([plotLine('Главный конфликт', 'in_progress')], 'external');

    const plan = await runFinalizer(book, 'closed', 0);

    expect(plan.mode).toBe('closed');
    expect(plan.completeness).toBe(0);
    expect(plan.threads.some(t => t.verdict === 'to_close')).toBe(true);
  });

  it('аудит финала вне ИИ-канала считает только локальную часть', async () => {
    const { runFinaleAudit } = await import('../runner');
    const book = makeBook([plotLine('Главный конфликт', 'in_progress')], 'external');

    const audit = await runFinaleAudit(book, 'closed', 0);

    expect(audit.passed).toBe(false);
    expect(audit.openThreads).toHaveLength(1);
    expect(audit.risks.every(r => r.source === 'local')).toBe(true);
  });

  it('чат-канал не добрее API: разбор ответа нормализуется так же', async () => {
    const { parseFinalePlanAnswer } = await import('../runner');
    const book = makeBook([plotLine('Главный конфликт', 'in_progress')]);
    // Главы в книге без текста: «все главы написаны» — неправда, и она отбрасывается
    // одинаково на обоих каналах.
    const answer = JSON.stringify({
      mode: 'closed',
      completeness: 100,
      verdict: 'Все 2 главы уже написаны, план не требуется.',
      suggestions: [],
      threads: [{ name: 'Главный конфликт' }],
      chapters: [],
      chapterCountDelta: 0,
    });

    const plan = parseFinalePlanAnswer(answer, book, 'closed', 0);

    expect(plan).not.toBeNull();
    expect(plan!.verdict.startsWith('Написано 0 из 2')).toBe(true);
    expect(plan!.completeness).toBe(0);
    expect(plan!.empty).toBe(true);
  });
});
