import { describe, expect, it } from 'vitest';
import { ideaDeveloperAgent } from '../prompts/meta/ideaDeveloper';
import { META_AGENT_CONFIGS } from '../prompts/meta';
import { META_AGENT_IDS } from '../../types/agent';
import {
  BRIEF_SECTIONS,
  countRecognizedComponents,
  parseCreativeBrief,
} from '../../types/creativeBrief';

describe('мета-агент «Проработчик замысла»', () => {
  it('зарегистрирован как мета-агент в реестре', () => {
    expect(META_AGENT_IDS).toContain('ideaDeveloper');
    expect(META_AGENT_CONFIGS.ideaDeveloper).toBeDefined();
    expect(META_AGENT_CONFIGS.ideaDeveloper.responseFormat).toBe('text');
    expect(META_AGENT_CONFIGS.ideaDeveloper.meta).toBe(true);
  });

  it('просит ровно те метки, которые разбирает parseCreativeBrief', () => {
    for (const section of BRIEF_SECTIONS) {
      expect(ideaDeveloperAgent.systemPrompt).toContain(section.marker);
    }
  });

  it('каждая метка промпта разбирается на свой компонент замысла', () => {
    for (const section of BRIEF_SECTIONS) {
      const brief = parseCreativeBrief(`${section.marker}\nСодержимое раздела замысла.`);
      expect(countRecognizedComponents(brief)).toBeGreaterThanOrEqual(1);
    }
  });

  it('в промпте есть обязательные разделы контракта агента', () => {
    const text = ideaDeveloperAgent.systemPrompt;
    for (const heading of ['[РОЛЬ]', '[ЗАДАЧА]', '[ЖЁСТКИЕ ПРАВИЛА]', '[ФОРМАТ ВЫВОДА]']) {
      expect(text).toContain(heading);
    }
  });
});
