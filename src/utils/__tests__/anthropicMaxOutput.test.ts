import { describe, it, expect } from 'vitest';
import { anthropicDefaultMaxOutput, ANTHROPIC_DEFAULT_MAX_OUTPUT } from '../anthropicMaxOutput';

describe('anthropicDefaultMaxOutput', () => {
  it('uses the model family ceiling for known Claude generations', () => {
    expect(anthropicDefaultMaxOutput('claude-3-5-sonnet-20241022')).toBe(8192);
    expect(anthropicDefaultMaxOutput('claude-3-opus-20240229')).toBe(4096);
    expect(anthropicDefaultMaxOutput('claude-3-7-sonnet-20250219')).toBe(64000);
    expect(anthropicDefaultMaxOutput('claude-sonnet-4-20250514')).toBe(32000);
  });

  it('is case-insensitive and tolerant of the models/ prefix', () => {
    expect(anthropicDefaultMaxOutput('CLAUDE-3.5-HAIKU')).toBe(8192);
    expect(anthropicDefaultMaxOutput('models/claude-3-5-sonnet')).toBe(8192);
  });

  it('falls back to a safe ceiling for unknown or missing models', () => {
    expect(anthropicDefaultMaxOutput(undefined)).toBe(ANTHROPIC_DEFAULT_MAX_OUTPUT);
    expect(anthropicDefaultMaxOutput('')).toBe(ANTHROPIC_DEFAULT_MAX_OUTPUT);
    expect(anthropicDefaultMaxOutput('some-future-model')).toBe(ANTHROPIC_DEFAULT_MAX_OUTPUT);
  });
});
