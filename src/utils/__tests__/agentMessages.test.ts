import { describe, it, expect } from 'vitest';
import { describeEmptyAgentOutput, isReasoningModel } from '../agentMessages';

describe('isReasoningModel', () => {
  it('detects reasoner and o-series models', () => {
    expect(isReasoningModel('deepseek-reasoner')).toBe(true);
    expect(isReasoningModel('o1-mini')).toBe(true);
    expect(isReasoningModel('o3')).toBe(true);
    expect(isReasoningModel('deepseek-r1')).toBe(true);
  });

  it('does not flag ordinary chat models', () => {
    expect(isReasoningModel('deepseek-chat')).toBe(false);
    expect(isReasoningModel('gpt-4o-mini')).toBe(false);
    expect(isReasoningModel(undefined)).toBe(false);
  });
});

describe('describeEmptyAgentOutput', () => {
  it('explains the reasoning-model cause and advises a chat model', () => {
    const msg = describeEmptyAgentOutput({
      agentLabel: 'Мастер ревизии (Reviser)',
      provider: 'deepseek',
      model: 'deepseek-reasoner',
    });

    expect(msg).toContain('Мастер ревизии (Reviser)');
    expect(msg).toContain('DEEPSEEK');
    expect(msg).toContain('deepseek-reasoner');
    expect(msg.toLowerCase()).toContain('reasoning');
    expect(msg).toContain('deepseek-chat');
  });

  it('advises raising max tokens for an ordinary model and does not suggest deepseek-chat', () => {
    const msg = describeEmptyAgentOutput({
      agentLabel: 'Мастер прозы (Writer)',
      provider: 'openai',
      model: 'gpt-4o-mini',
    });

    expect(msg).toContain('Мастер прозы (Writer)');
    expect(msg).toContain('OPENAI');
    expect(msg).toContain('gpt-4o-mini');
    expect(msg).toContain('max tokens');
    expect(msg).not.toContain('deepseek-chat');
  });

  it('still produces a message without provider/model details', () => {
    const msg = describeEmptyAgentOutput({ agentLabel: 'Критик (Critic)' });
    expect(msg).toContain('Критик (Critic)');
    expect(msg).toContain('max tokens');
  });
});
