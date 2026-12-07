import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { estimateStageCost } from '../../stores/usePipelineStore';
import { buildStageUserPrompt, getEffectiveAgentConfig, resolveAgentSystemPrompt } from '../../agents/runner';
import { estimateTokens } from '../llmClient';
import { getStablePromptPrefix, resetContextSession } from '../contextSession';
import type { Book } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';

function makeBook(): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис истории',
    createdAt: 0,
    updatedAt: 0,
    targetAudience: { age: 'adult', readerExpectation: 'Динамичный сюжет' },
    styleConfig: {
      selectedAuthors: [],
      selectedGenres: ['Фэнтези'],
      customToneInstructions: '',
      userQuotes: {},
    },
    entities: {
      characters: [{ id: 'c1', name: 'Ария', status: 'active', description: 'героиня' }],
      locations: [],
      items: [],
      plotLines: [],
    },
    chapters: [
      {
        id: 'ch1',
        number: 1,
        title: 'Начало',
        plan: 'План первой главы',
        content: 'Ария вошла в лес и услышала вой.',
        wordCount: 8,
        status: 'draft',
      },
    ],
  } as unknown as Book;
}

function stage(agentId: string, kind: PipelineStage['kind']): PipelineStage {
  return {
    id: `s-${agentId}`,
    agentId,
    kind,
    label: agentId,
    icon: 'pen',
    enabled: true,
  } as PipelineStage;
}

beforeEach(() => {
  stubWebStorage();
  resetContextSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Один счёт: `estimateStageCost` = system + user-промпт.
 *
 * Контракт важен не сам по себе: контекст книги лежит **внутри** user-промпта,
 * и отдельное прибавление контекста сверху двоило цифру в мастере — оценка
 * обещала расход вдвое больше реального промпта.
 */
describe('estimateStageCost', () => {
  it('equals the system prompt plus the real user prompt', () => {
    const book = makeBook();
    const critic = stage('critic', 'analysis');
    const system = resolveAgentSystemPrompt(getEffectiveAgentConfig('critic', book), book);
    const user = buildStageUserPrompt(book, critic, 2, { systemPrompt: system });

    expect(estimateStageCost(critic, book)).toBe(
      estimateTokens(system) + estimateTokens(user)
    );
  });

  it('does not count the book context twice', () => {
    const book = makeBook();
    const writer = stage('writer', 'prose');
    const system = resolveAgentSystemPrompt(getEffectiveAgentConfig('writer', book), book);
    const user = buildStageUserPrompt(book, writer, 2, { systemPrompt: system });

    // Верхняя граница «как у реального промпта»: оценка не больше 120 % текста
    // задания и не меньше 80 % — двоение сразу вышло бы за обе границы.
    const real = estimateTokens(system) + estimateTokens(user);
    expect(estimateStageCost(writer, book)).toBeLessThanOrEqual(Math.ceil(real * 1.2));
    expect(estimateStageCost(writer, book)).toBeGreaterThanOrEqual(Math.floor(real * 0.8));
  });

  it('does not register the prompt session when estimating', () => {
    const book = makeBook();
    expect(getStablePromptPrefix()).toBeNull();

    estimateStageCost(stage('writer', 'prose'), book);

    expect(getStablePromptPrefix()).toBeNull();
  });

  it('stays zero for a free external stage', () => {
    const book = makeBook();
    expect(estimateStageCost({ ...stage('critic', 'analysis'), mode: 'external' }, book)).toBe(0);
  });

  it('is free without a book', () => {
    expect(estimateStageCost(stage('critic', 'analysis'), null)).toBe(0);
  });
});
