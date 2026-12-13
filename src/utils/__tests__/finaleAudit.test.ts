import { describe, it, expect } from 'vitest';
import { mergeFinaleAudit, runDeterministicFinaleAudit } from '../finaleControl';
import { FinaleAuditResult } from '../../types/finale';
import { makeBook, plotLine, risk } from './finaleControlFixtures';

describe('runDeterministicFinaleAudit', () => {
  it('находит незакрытые линии и критичный незакрытый финал', () => {
    const book = makeBook({
      lines: [
        plotLine('Финал и развязка', 'in_progress', 'main'),
        plotLine('Побочная интрига', 'planned', 'minor'),
      ],
      chapterCount: 5,
      writtenChapters: 5,
    });

    const audit = runDeterministicFinaleAudit(book, 'closed', 0);

    expect(audit.closedCount).toBe(0);
    expect(audit.openThreads.map(t => t.name)).toEqual(['Финал и развязка', 'Побочная интрига']);
    expect(audit.risks.some(r => r.severity === 'critical')).toBe(true);
    expect(audit.risks.every(r => r.source === 'local')).toBe(true);
    expect(audit.passed).toBe(false);
    expect(audit.logicalScore).toBeLessThan(100);
  });

  it('до финала не ставит критических рисков и указывает главу закрытия', () => {
    const book = makeBook({
      lines: [
        plotLine('Финал и развязка', 'in_progress', 'main'),
        plotLine('Побочная интрига', 'planned', 'minor'),
      ],
      chapterCount: 12,
      writtenChapters: 8,
      targetChapterCount: 12,
    });

    const audit = runDeterministicFinaleAudit(book, 'closed', 0);

    expect(audit.risks.some(r => r.severity === 'critical')).toBe(false);
    const finaleRisk = audit.risks.find(r => r.issue.startsWith('Линия финала'));
    expect(finaleRisk?.severity).toBe('warning');
    expect(finaleRisk?.suggestion).toContain('главе 12');
    expect(finaleRisk?.suggestion).toContain('4 главы');
    expect(audit.verdict).toContain('Финал впереди');
  });

  it('проходит, когда все линии закрыты', () => {
    const book = makeBook({
      lines: [
        plotLine('Главный конфликт', 'resolved', 'main', {
          resolutionChapter: 11,
          resolutionSummary: 'Герой отдаёт артефакт, конфликт снят.',
        }),
      ],
      chapterCount: 12,
    });

    const audit = runDeterministicFinaleAudit(book, 'closed', 0);
    expect(audit.passed).toBe(true);
    expect(audit.logicalScore).toBe(100);
    expect(audit.openThreads).toHaveLength(0);
    expect(audit.closedCount).toBe(1);
  });

  it('помечает закрытие без провенанса: без главы — предупреждение, без описания — информация', () => {
    const book = makeBook({
      lines: [
        plotLine('Старая арка', 'resolved', 'main'),
        plotLine('Крючок без причины', 'abandoned', 'minor'),
      ],
      chapterCount: 12,
    });

    const audit = runDeterministicFinaleAudit(book, 'closed', 0);

    expect(
      audit.risks.some(
        r => r.issue === 'Линия «Старая арка» закрыта без главы закрытия' && r.severity === 'warning'
      )
    ).toBe(true);
    expect(
      audit.risks.some(
        r => r.issue === 'Линия «Старая арка» закрыта, но неизвестно как' && r.severity === 'info'
      )
    ).toBe(true);
    expect(
      audit.risks.some(
        r => r.issue === 'Крючок «Крючок без причины» оставлен без причины' && r.severity === 'warning'
      )
    ).toBe(true);
    // Риски провенанса не мешают финалу считаться целостным.
    expect(audit.passed).toBe(true);
  });

  it('не ищет провенанс у линий, закрытых текстом с описанием', () => {
    const book = makeBook({
      lines: [
        plotLine('Акро', 'resolved', 'main', {
          resolutionChapter: 4,
          resolutionSummary: 'Закрыта в четвёртой главе.',
        }),
      ],
      chapterCount: 4,
    });

    const audit = runDeterministicFinaleAudit(book, 'closed', 0);
    expect(audit.risks).toHaveLength(0);
    expect(audit.logicalScore).toBe(100);
  });

  it('допускает открытые крючки в гибридном финале, но не сверх допуска', () => {
    const book = makeBook({
      lines: [
        plotLine('Главный конфликт', 'resolved', 'main'),
        plotLine('Задел на сиквел', 'planned', 'minor'),
      ],
      chapterCount: 12,
    });

    expect(runDeterministicFinaleAudit(book, 'hybrid', 1).passed).toBe(true);
    expect(runDeterministicFinaleAudit(book, 'hybrid', 0).passed).toBe(false);
  });

  it('не пропускает открытую основную линию даже при допуске крючков', () => {
    const book = makeBook({
      lines: [plotLine('Арка героя', 'in_progress', 'main')],
      chapterCount: 12,
    });
    expect(runDeterministicFinaleAudit(book, 'hybrid', 3).passed).toBe(false);
  });

  it('проставляет вердикт «намеренно открыта» второстепенным линиям в открытом финале', () => {
    const book = makeBook({
      lines: [plotLine('Побочная интрига', 'planned', 'minor')],
      chapterCount: 12,
    });
    const audit = runDeterministicFinaleAudit(book, 'open', 2);
    expect(audit.openThreads[0].verdict).toBe('intentionally_open');
    expect(audit.passed).toBe(true);
  });
});

describe('mergeFinaleAudit', () => {
  const base = (overrides?: Partial<FinaleAuditResult>): FinaleAuditResult => ({
    closedCount: 1,
    openThreads: [],
    risks: [],
    logicalScore: 100,
    verdict: 'Локальный вердикт',
    passed: true,
    ...overrides,
  });

  it('возвращает локальный отчёт, когда ИИ-части нет', () => {
    const deterministic = base({ logicalScore: 80 });
    expect(mergeFinaleAudit(deterministic, null)).toEqual(deterministic);
  });

  it('дедуплицирует риски и берёт минимум индекса целостности', () => {
    const deterministic = base({
      logicalScore: 90,
      risks: [risk({ issue: 'Линия «A» не завершена', entityName: 'A', source: 'local' })],
    });
    const llm = base({
      logicalScore: 70,
      verdict: 'Вердикт ИИ',
      risks: [
        risk({ issue: 'Линия «A» не завершена', entityName: 'A', severity: 'info' }),
        risk({ issue: 'Слабая подготовка финала', entityName: 'B', severity: 'warning' }),
      ],
    });

    const merged = mergeFinaleAudit(deterministic, llm);
    expect(merged.risks).toHaveLength(2);
    expect(merged.logicalScore).toBe(70);
    expect(merged.verdict).toBe('Вердикт ИИ');
    expect(merged.risks.find(r => r.issue === 'Слабая подготовка финала')?.source).toBe('llm');
  });

  it('объединяет открытые линии без дублей', () => {
    const deterministic = base({
      openThreads: [{ name: 'Арка героя', status: 'in_progress', verdict: 'to_close', note: '' }],
    });
    const llm = base({
      openThreads: [
        { name: 'Арка героя', status: 'in_progress', verdict: 'to_close', note: 'дубль' },
        { name: 'Задел', status: 'planned', verdict: 'intentionally_open', note: '' },
      ],
    });

    const merged = mergeFinaleAudit(deterministic, llm);
    expect(merged.openThreads.map(t => t.name)).toEqual(['Арка героя', 'Задел']);
  });

  it('проваливает финал при критическом риске из ИИ', () => {
    const deterministic = base();
    const llm = base({
      risks: [risk({ severity: 'critical', issue: 'Незакрытый главный конфликт' })],
    });

    expect(mergeFinaleAudit(deterministic, llm).passed).toBe(false);
  });
});
