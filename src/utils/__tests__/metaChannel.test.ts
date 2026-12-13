import { describe, expect, it } from 'vitest';
import { makeBook } from '../../test/factories/book';
import { resolveMetaChannel } from '../metaChannel';
import { resolveAgentChannel } from '../pipelineResolve';
import type { Book } from '../../types/book';

/** Служебные агенты — те, у которых нет этапа в пайплайне книги. */
const META_AGENTS = [
  'finalizer',
  'finaleAuditor',
  'bibleCompactor',
  'styleSecretary',
  'chapterMeta',
];

const withChannel = (channel: 'api' | 'external') =>
  makeBook({ generationConfig: { channel } as Book['generationConfig'] });

describe('канал служебного агента', () => {
  it('«весь прогон в чате» закрывает API для всех служебных агентов', () => {
    const book = withChannel('external');
    for (const agentId of META_AGENTS) {
      expect(resolveMetaChannel(book, agentId), agentId).toBe('external');
    }
  });

  it('явный канал прогона важнее настройки агента', () => {
    // Настройка агента может стоять «внешний чат», но прогон выбран в API —
    // служебный вызов идёт в API, и наоборот: прогон в чате не тратит ключ.
    expect(resolveMetaChannel(withChannel('api'), 'finalizer')).toBe('api');
    expect(resolveMetaChannel(withChannel('external'), 'finalizer')).toBe('external');
  });

  it('без канала прогона решает настройка агента', () => {
    const book = makeBook();
    for (const agentId of META_AGENTS) {
      expect(resolveMetaChannel(book, agentId), agentId).toBe(
        resolveAgentChannel(book, agentId)
      );
    }
  });

  it('книги нет — тот же дефолт, что у настройки агента', () => {
    expect(resolveMetaChannel(null, 'finalizer')).toBe(resolveAgentChannel(null, 'finalizer'));
    expect(resolveMetaChannel(undefined, 'chapterMeta')).toBe(
      resolveAgentChannel(undefined, 'chapterMeta')
    );
  });
});
