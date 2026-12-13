import { describe, expect, it } from 'vitest';
import { describeRevisionSkip, hasActionableNotes, shouldSkipRevision } from '../continuousRevisionSkip';
import { emptyRevisionBrief, type RevisionBrief } from '../../types/revision';
import type { CritiqueResult } from '../../types/agent';

function critique(pacing: number, dialogue: number, emotional: number): CritiqueResult {
  return {
    pacingScore: pacing,
    dialogueScore: dialogue,
    emotionalImpactScore: emotional,
    analysisSummary: '',
    strengths: [],
    weaknesses: [],
    concreteSuggestions: [],
  };
}

const cleanBrief: RevisionBrief = emptyRevisionBrief();

function briefWith(patch: Partial<RevisionBrief>): RevisionBrief {
  return { ...emptyRevisionBrief(), ...patch };
}

describe('пропуск ревизии', () => {
  it('пропускает только по галочке, при пустом паспорте и оценке ≥ 8', () => {
    expect(
      shouldSkipRevision({ brief: cleanBrief, critique: critique(9, 8, 8), enabled: true })
    ).toBe(true);
  });

  it('без галочки не пропускает никогда', () => {
    expect(
      shouldSkipRevision({ brief: cleanBrief, critique: critique(10, 10, 10), enabled: false })
    ).toBe(false);
  });

  it('не пропускает, если в паспорте есть замечания', () => {
    for (const brief of [
      briefWith({ weaknesses: ['провисает темп'] }),
      briefWith({ suggestions: ['укоротить абзац'] }),
      briefWith({ continuityIssues: ['герой уже был ранен'] }),
      briefWith({ styleNotes: ['плохо: канцелярит'] }),
    ]) {
      expect(hasActionableNotes(brief)).toBe(true);
      expect(shouldSkipRevision({ brief, critique: critique(9, 9, 9), enabled: true })).toBe(false);
    }
  });

  it('метки автора не дают пропустить ревизию: их несёт блок, а не паспорт', () => {
    expect(hasActionableNotes(cleanBrief, true)).toBe(true);
    expect(
      shouldSkipRevision({
        brief: cleanBrief,
        critique: critique(9, 9, 9),
        enabled: true,
        hasAuthorNotes: true,
      })
    ).toBe(false);
    expect(
      shouldSkipRevision({ brief: cleanBrief, critique: critique(9, 9, 9), enabled: true })
    ).toBe(true);
  });

  it('мягкие тезисы беты правкой не считаются', () => {
    const brief = briefWith({ betaPoints: ['хотелось бы больше деталей'] });
    expect(hasActionableNotes(brief)).toBe(false);
    expect(shouldSkipRevision({ brief, critique: critique(8, 8, 8), enabled: true })).toBe(true);
  });

  it('низкая оценка не пропускает ревизию', () => {
    expect(
      shouldSkipRevision({ brief: cleanBrief, critique: critique(7, 7, 7), enabled: true })
    ).toBe(false);
  });

  it('отсутствие оценки (нет этапа «Критика») не пропускает ревизию', () => {
    expect(shouldSkipRevision({ brief: cleanBrief, critique: null, enabled: true })).toBe(false);
  });

  it('NaN в подшкалах не пропускает ревизию', () => {
    expect(
      shouldSkipRevision({ brief: cleanBrief, critique: critique(NaN, 9, 9), enabled: true })
    ).toBe(false);
  });

  it('строка монитора называет причину и оценку', () => {
    expect(describeRevisionSkip({ brief: cleanBrief, critique: critique(9, 8, 8) })).toBe(
      'Ревизия пропущена: замечаний нет, оценка 8.3'
    );
  });
});
