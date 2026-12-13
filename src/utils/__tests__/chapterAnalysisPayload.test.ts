import { describe, it, expect } from 'vitest';
import {
  ANALYSIS_PAYLOAD_FIELD_LIMIT,
  analysisPayloadPatchFromResults,
  analysisResultsFromPayload,
  buildPaletteRevisionBrief,
  buildRevisionBriefFromPayload,
  limitAnalysisPayloadField,
  mergeChapterAnalysisPayload,
} from '../chapterAnalysisPayload';

const CRITIC = JSON.stringify({
  weaknesses: ['Середина провисает.'],
  concreteSuggestions: ['Сократить описание шторма.'],
  planCompliance: ['Герой не встречает маяк.'],
});
const BETA = '1. Начало держит.\n2. Морган пока картонный.';
const CONTINUITY = JSON.stringify({ issues: [{ issue: 'Маяк погас дважды.' }] });

describe('analysisPayload', () => {
  it('сливает поля с прежним payload и обновляет отметку времени', () => {
    const before = Date.now();
    const first = mergeChapterAnalysisPayload(undefined, { critic: CRITIC, textUpdatedAt: 7 });
    const merged = mergeChapterAnalysisPayload(first, { beta: BETA });

    // Прежний ответ не теряется: патч дописывает только свои поля.
    expect(merged.critic).toBe(CRITIC);
    expect(merged.beta).toBe(BETA);
    expect(merged.textUpdatedAt).toBe(7);
    expect(merged.updatedAt).toBeGreaterThanOrEqual(before);
    expect(first.continuity).toBeUndefined();
  });

  it('снимает поле пустым ответом', () => {
    const withBeta = mergeChapterAnalysisPayload(undefined, { beta: BETA });
    const cleared = mergeChapterAnalysisPayload(withBeta, { beta: '   ' });
    expect(cleared.beta).toBeUndefined();
  });

  it('обновляет версию только пришедшего поля', () => {
    const first = mergeChapterAnalysisPayload(undefined, { critic: CRITIC, textUpdatedAt: 7 });
    const merged = mergeChapterAnalysisPayload(first, { beta: BETA, textUpdatedAt: 9 });
    expect(merged.criticTextUpdatedAt).toBe(7);
    expect(merged.betaTextUpdatedAt).toBe(9);
  });

  it('обрезает поле по лимиту с пометкой, а не хранит ответ целиком', () => {
    const long = 'а'.repeat(ANALYSIS_PAYLOAD_FIELD_LIMIT + 500);
    const limited = limitAnalysisPayloadField(long);

    expect(limited.length).toBeLessThanOrEqual(ANALYSIS_PAYLOAD_FIELD_LIMIT);
    expect(limited).toContain('ответ обрезан при сохранении');
    expect(limited.startsWith('а'.repeat(100))).toBe(true);
  });

  it('короткий ответ не трогает', () => {
    expect(limitAnalysisPayloadField(BETA)).toBe(BETA);
  });

  it('собирает результаты трёх агентов из payload с версией текста', () => {
    const results = analysisResultsFromPayload({
      critic: CRITIC,
      beta: BETA,
      continuity: CONTINUITY,
      textUpdatedAt: 42,
      updatedAt: 1,
    });

    expect(results.map(item => item.agentId)).toEqual([
      'critic',
      'betaReader',
      'continuityChecker',
    ]);
    expect(results.every(item => item.textUpdatedAt === 42)).toBe(true);
  });

  it('собирает паспорт правок из payload (фолбэк пустой сессии)', () => {
    const brief = buildRevisionBriefFromPayload({
      critic: CRITIC,
      beta: BETA,
      continuity: CONTINUITY,
      updatedAt: 1,
    });

    expect(brief.weaknesses).toContain('Середина провисает.');
    expect(brief.suggestions).toContain('Сократить описание шторма.');
    expect(brief.planGaps).toContain('Герой не встречает маяк.');
    expect(brief.betaPoints.length).toBeGreaterThan(0);
    expect(brief.continuityIssues).toContain('Маяк погас дважды.');
  });

  it('палитра: пустая сессия берёт payload, непустая важнее него', () => {
    const payload = { critic: CRITIC, continuity: CONTINUITY, updatedAt: 1 };

    const fromPayload = buildPaletteRevisionBrief({}, payload);
    expect(fromPayload.weaknesses).toContain('Середина провисает.');
    expect(fromPayload.continuityIssues).toContain('Маяк погас дважды.');

    const fromSession = buildPaletteRevisionBrief({ beta: BETA }, payload);
    expect(fromSession.betaPoints.length).toBeGreaterThan(0);
    // Состояние сессии не смешивается с payload: иначе замечания прежней
    // версии текста выглядели бы свежими.
    expect(fromSession.weaknesses).toHaveLength(0);
  });

  it('патч из результатов знает только три поля payload', () => {
    const patch = analysisPayloadPatchFromResults(
      [
        { agentId: 'critic', text: CRITIC },
        { agentId: 'customAgent', text: 'чужой ответ' },
        { agentId: 'continuityChecker', text: CONTINUITY },
      ],
      15
    );

    expect(patch).toEqual({ critic: CRITIC, continuity: CONTINUITY, textUpdatedAt: 15 });
  });

  it('без известных агентов патча нет', () => {
    expect(
      analysisPayloadPatchFromResults([{ agentId: 'customAgent', text: 'ответ' }])
    ).toBeNull();
  });
});
