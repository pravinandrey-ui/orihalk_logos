import { describe, it, expect } from 'vitest';
import type { PipelineStage } from '../../types/pipeline';
import { makeBook, makePipeline, makeStage } from '../../test/factories';
import { hasWorldStage, isAssistantBook, resolveWorldStage } from '../pipelineResolve';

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

describe('isAssistantBook', () => {
  it('авторский контур по явному пайплайну без прозы — true', () => {
    const book = makeBook({
      pipeline: makePipeline({ stages: [makeStage({ kind: 'plan', id: 'plan' }), world()] }),
    });
    expect(isAssistantBook(book)).toBe(true);
  });

  it('быстрый старт без пайплайна (шаги только «Мир») — авторский контур', () => {
    const book = makeBook({
      generationConfig: { steps: ['world'], targetChapterCount: 5, pauseBetweenChapters: false },
    });
    expect(isAssistantBook(book)).toBe(true);
  });

  it('выключенный «Текст» в обычном пайплайне не превращает книгу в авторский контур', () => {
    const book = makeBook({
      pipeline: makePipeline({
        stages: [
          makeStage({ kind: 'plan', id: 'plan' }),
          makeStage({ kind: 'prose', id: 'text', enabled: false }),
          world(),
        ],
      }),
    });
    expect(isAssistantBook(book)).toBe(false);
  });

  it('legacy-шаги с «Текстом» не считаются авторским контуром', () => {
    const book = makeBook({
      generationConfig: { steps: ['plan', 'text', 'world'], targetChapterCount: 5, pauseBetweenChapters: false },
    });
    expect(isAssistantBook(book)).toBe(false);
  });
});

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
