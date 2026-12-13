import { describe, expect, it } from 'vitest';
import { buildStageRunMeta } from '../analyticsProvenance';
import { PROMPT_SET_VERSIONS } from '../../agents/prompts/sets/version';
import { makeBook, makeStage } from '../../test/factories';

/**
 * Провенанс обязан называть версию действующего набора, а не только базы:
 * иначе жанровая/сборниковая правка промпта выглядит как базовая.
 */
describe('buildStageRunMeta: версия набора', () => {
  it('пишет версию collection-набора', () => {
    const book = makeBook({ promptSetId: 'collection' });
    const stage = makeStage({ agentId: 'writer', kind: 'prose' });
    const meta = buildStageRunMeta(book, stage);
    expect(meta.promptVersion).toBe(PROMPT_SET_VERSIONS.collection);
  });

  it('пишет версию жанрового набора', () => {
    const book = makeBook({ promptSetId: 'darkFantasy' });
    const stage = makeStage({ agentId: 'critic', kind: 'analysis' });
    const meta = buildStageRunMeta(book, stage);
    expect(meta.promptVersion).toBe(PROMPT_SET_VERSIONS.darkFantasy);
  });
});
