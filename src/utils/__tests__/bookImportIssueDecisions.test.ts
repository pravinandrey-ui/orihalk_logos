import { describe, expect, it } from 'vitest';
import type { ImportIssue } from '../../types/bookImport';
import {
  decisionOf,
  deliveredIssues,
  issueKey,
  issuesDecisionCounts,
  normalizeIssueDecisions,
  withDecision,
} from '../bookImport/issueDecisions';

/**
 * Решения по замечаниям: ключ, значение по умолчанию и доставка.
 *
 * Ключ — обещание стабильности: повторный разбор набора не должен сбрасывать
 * решения автора, а разные замечания не должны схлопываться в одно (иначе
 * «Игнорировать» скрывало бы и соседнюю причину).
 */

const issue = (patch: Partial<ImportIssue> = {}): ImportIssue => ({
  chapterNumber: 1,
  severity: 'logic',
  issue: 'Мария не помнит дорогу.',
  quote: '',
  suggestion: '',
  ...patch,
});

describe('issueKey', () => {
  it('не зависит от порядка и индекса в массиве', () => {
    expect(issueKey(issue())).toBe(issueKey(issue()));
  });

  it('различает одну и ту же формулировку в разных главах', () => {
    expect(issueKey(issue({ chapterNumber: 2 }))).not.toBe(issueKey(issue()));
  });

  it('различает разные замечания одной главы', () => {
    expect(issueKey(issue({ issue: 'Другая причина.' }))).not.toBe(issueKey(issue()));
    expect(issueKey(issue({ severity: 'continuity' }))).not.toBe(issueKey(issue()));
  });

  it('не считает пробелы по краям разными замечаниями', () => {
    expect(issueKey(issue({ issue: '  Мария не помнит дорогу.  ' }))).toBe(issueKey(issue()));
  });
});

describe('decisionOf', () => {
  it('по умолчанию замечание едет в книгу', () => {
    expect(decisionOf({}, issue())).toBe('book');
    expect(decisionOf(undefined, issue())).toBe('book');
  });

  it('читает явный игнор и не путает его с книгой', () => {
    const decisions = { [issueKey(issue())]: 'ignored' as const };
    expect(decisionOf(decisions, issue())).toBe('ignored');
    expect(decisionOf(decisions, issue({ chapterNumber: 2 }))).toBe('book');
  });
});

describe('deliveredIssues и счётчики', () => {
  const first = issue();
  const second = issue({ chapterNumber: 2, issue: 'Хозяин ждёт дольше, чем знаком.' });

  it('оставляет только принятые', () => {
    const decisions = { [issueKey(first)]: 'ignored' as const };
    expect(deliveredIssues([first, second], decisions)).toEqual([second]);
  });

  it('считает «в книгу» и «игнорировано» без второго источника', () => {
    const decisions = { [issueKey(first)]: 'ignored' as const };
    expect(issuesDecisionCounts([first, second], decisions)).toEqual({
      total: 2,
      toBook: 1,
      ignored: 1,
    });
  });
});

describe('withDecision и normalizeIssueDecisions', () => {
  it('добавляет решение, не теряя остальные', () => {
    const decisions = withDecision({ чужой: 'ignored' }, issue(), 'ignored');
    expect(decisions['чужой']).toBe('ignored');
    expect(decisions[issueKey(issue())]).toBe('ignored');
  });

  it('старый черновик без поля читается как «всё в книгу»', () => {
    expect(normalizeIssueDecisions(undefined)).toEqual({});
    expect(normalizeIssueDecisions(null)).toEqual({});
  });

  it('мусор отбрасывается, а не прячет замечания', () => {
    expect(
      normalizeIssueDecisions({ a: 'ignored', b: 'book', c: 'удалить', d: 42, '': 'ignored' })
    ).toEqual({ a: 'ignored', b: 'book' });
    expect(normalizeIssueDecisions(['ignored'])).toEqual({});
  });
});
