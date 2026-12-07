import { describe, it, expect } from 'vitest';
import type { PipelineStage } from '../../types/pipeline';
import { makeBook, makePipeline, makeStage } from '../../test/factories';
import { hasWorldStage, resolveWorldStage } from '../pipelineResolve';

/**
 * «Мир» в пайплайне книги: предикат `hasWorldStage`.
 *
 * Он отвечает на вопрос «кто обслужит Библию» и решает, открывать ли модалку
 * свежести (`shouldAskBibleFreshness`). Проверяем ровно те случаи, которые
 * встречаются в книгах: свой пайплайн с «Миром», без него и с выключенным этапом.
 */

/** Этап «Мир»: единственный, кто обслуживает Библию. */
function world(over: Partial<PipelineStage> = {}): PipelineStage {
  return makeStage({
    agentId: 'continuityChecker',
    kind: 'world',
    label: 'Мир',
    icon: 'globe',
    ...over,
  });
}

describe('hasWorldStage', () => {
  it('true, когда в прогоне есть этап «Мир»', () => {
    const book = makeBook({
      pipeline: makePipeline({ stages: [makeStage(), world()] }),
    });

    expect(hasWorldStage(book)).toBe(true);
    expect(resolveWorldStage(book)?.kind).toBe('world');
  });

  it('false, когда этапа «Мир» в прогоне нет', () => {
    const book = makeBook({ pipeline: makePipeline({ stages: [makeStage()] }) });

    expect(hasWorldStage(book)).toBe(false);
  });

  it('выключенный «Мир» ничего не обслуживает', () => {
    const book = makeBook({ pipeline: makePipeline({ stages: [world({ enabled: false })] }) });

    expect(hasWorldStage(book)).toBe(false);
  });

  it('пустой пайплайн не притворяется «Миром»', () => {
    expect(hasWorldStage(makeBook({ pipeline: makePipeline({ stages: [] }) }))).toBe(false);
  });

  it('ищет по `kind`, а не по подписи этапа', () => {
    const book = makeBook({
      pipeline: makePipeline({ stages: [makeStage({ label: 'Мир', kind: 'prose' })] }),
    });

    expect(hasWorldStage(book)).toBe(false);
  });
});
