import { describe, it, expect } from 'vitest';
import { activityDetailText } from '../apiActivityText';
import { API_PHASE_LABELS, type ApiPhase } from '../../../stores/useApiStatsStore';
import type { LLMProvider } from '../../../types/api';

/**
 * Правило «один статус — одно место»: бейдж называет фазу, пояснение говорит,
 * что происходит, и слово фазы в нём не повторяется. Раньше пояснение читало
 * `activeRequest.stage`, поэтому рядом с бейджем «Ожидание» стояло ещё одно
 * «Ожидание ответа от…» — от прошлого состояния.
 */
const PHASES: ApiPhase[] = [
  'prepare',
  'request',
  'awaiting',
  'receiving',
  'parsing',
  'done',
  'error',
  'aborted',
];

const textFor = (phase: ApiPhase, provider: LLMProvider = 'deepseek', responseChars = 12) =>
  activityDetailText({ phase, provider, responseChars });

describe('activityDetailText', () => {
  it('у каждой фазы есть пояснение', () => {
    for (const phase of PHASES) {
      expect(textFor(phase).trim().length, `фаза ${phase} без текста`).toBeGreaterThan(0);
    }
  });

  it('пояснение не повторяет слово фазы', () => {
    // Проверяются именно те две фазы, где повтор и был: «Ожидание ответа от…» и
    // «Получение ответа… N симв.».
    for (const phase of ['awaiting', 'receiving'] as ApiPhase[]) {
      const label = API_PHASE_LABELS[phase];
      const detail = textFor(phase);
      expect(detail.toLowerCase(), `«${label}» названа дважды: ${detail}`).not.toContain(
        label.toLowerCase()
      );
    }
  });

  it('в ожидании назван провайдер, а не слово «ожидание»', () => {
    expect(textFor('awaiting', 'local')).toBe('LOCAL считает…');
    expect(textFor('awaiting', 'openai')).toBe('OPENAI считает…');
    expect(textFor('awaiting', 'local').toLowerCase()).not.toContain('ожида');
  });

  it('в получении стоит счётчик символов', () => {
    expect(textFor('receiving', 'local', 12)).toBe('поток · 12 симв.');
    expect(textFor('receiving', 'local', 12)).toContain('12');
  });

  it('разбор говорит о структурированном ответе', () => {
    expect(textFor('parsing')).toContain('структурированного ответа');
  });
});
