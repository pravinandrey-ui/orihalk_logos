import { describe, expect, it } from 'vitest';
import {
  HUMANIZATION_LEVELS,
  antiAiEnabled,
  applyHumanizationLevel,
  normalizeHumanizationLevel,
  resolveHumanizationLevel,
  requiresProofreading,
  strictCriticRequired,
} from '../humanizationLevel';
import { ANTI_AI_CRITIC_RULE, ANTI_AI_RULES } from '../../agents/prompts/sets/shared/rules';

describe('normalizeHumanizationLevel', () => {
  it('знает три режима и терпим к мусору', () => {
    expect(HUMANIZATION_LEVELS).toEqual(['strict', 'balanced', 'off']);
    expect(normalizeHumanizationLevel('strict')).toBe('strict');
    expect(normalizeHumanizationLevel('off')).toBe('off');
    expect(normalizeHumanizationLevel('что-то')).toBe('balanced');
    expect(normalizeHumanizationLevel(undefined)).toBe('balanced');
  });
});

describe('applyHumanizationLevel', () => {
  const prompt = `Правило один.\n${ANTI_AI_RULES}\nПравило два.\n${ANTI_AI_CRITIC_RULE}\nКонец.`;

  it('в сбалансированном режиме текст не меняется', () => {
    expect(applyHumanizationLevel(prompt, 'balanced')).toBe(prompt);
    expect(applyHumanizationLevel(prompt, 'strict')).toBe(prompt);
  });

  it('в режиме «выкл» снимает общий блок и правило критика', () => {
    const result = applyHumanizationLevel(prompt, 'off');

    expect(result).not.toContain(ANTI_AI_RULES);
    expect(result).not.toContain(ANTI_AI_CRITIC_RULE);
    expect(result).toContain('Правило один.');
    expect(result).toContain('Правило два.');
    expect(result).toContain('Конец.');
  });

  it('не трогает текст без наших констант', () => {
    expect(applyHumanizationLevel('Просто текст', 'off')).toBe('Просто текст');
    expect(applyHumanizationLevel('', 'off')).toBe('');
  });
});

describe('режимы', () => {
  it('«выкл» отключает блок, остальные включают', () => {
    expect(antiAiEnabled('off')).toBe(false);
    expect(antiAiEnabled('balanced')).toBe(true);
    expect(antiAiEnabled('strict')).toBe(true);
  });

  it('обязательный корректор и строгий критик — только «строго»', () => {
    expect(requiresProofreading('strict')).toBe(true);
    expect(requiresProofreading('balanced')).toBe(false);
    expect(strictCriticRequired('strict')).toBe(true);
    expect(strictCriticRequired('off')).toBe(false);
  });
});

describe('resolveHumanizationLevel', () => {
  it('переопределение книги важнее настройки', () => {
    const book = { humanizationLevel: 'off' } as never;

    expect(resolveHumanizationLevel(book)).toBe('off');
  });

  it('без книги и переопределения — «сбалансированно»', () => {
    expect(resolveHumanizationLevel(null)).toBe('balanced');
    expect(resolveHumanizationLevel({} as never)).toBe('balanced');
  });
});
