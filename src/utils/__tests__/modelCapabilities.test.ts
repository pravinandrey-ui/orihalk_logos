import { describe, it, expect } from 'vitest';
import { getModelCapabilities, isReasonerModel } from '../../data/modelCapabilities';

describe('getModelCapabilities', () => {
  it('flags deepseek-reasoner as reasoner without json mode / temperature', () => {
    const caps = getModelCapabilities('deepseek', 'deepseek-reasoner');
    expect(caps.kind).toBe('reasoner');
    expect(caps.supportsJsonMode).toBe(false);
    expect(caps.supportsTemperature).toBe(false);
  });

  it('treats deepseek-chat as a normal chat model', () => {
    const caps = getModelCapabilities('deepseek', 'deepseek-chat');
    expect(caps.kind).toBe('chat');
    expect(caps.supportsJsonMode).toBe(true);
    expect(caps.supportsTemperature).toBe(true);
  });

  it('flags OpenAI o1/o3 models as reasoners', () => {
    expect(isReasonerModel('openai', 'o1-mini')).toBe(true);
    expect(isReasonerModel('openai', 'o3-mini')).toBe(true);
    expect(isReasonerModel('openai', 'gpt-4o')).toBe(false);
  });

  it('flags openrouter :free reasoner variants', () => {
    expect(isReasonerModel('openrouter', 'deepseek/deepseek-r1:free')).toBe(true);
    expect(isReasonerModel('openrouter', 'deepseek/deepseek-chat:free')).toBe(false);
  });
});
