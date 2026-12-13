import { describe, it, expect } from 'vitest';
import {
  resolveAgentChannel,
  resolveManualStageChannel,
  resolveRunStages,
  resolveStageChannel,
} from '../pipelineResolve';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { makeBook, makePipeline, makeStage } from '../../test/factories';
import type { Book } from '../../types/book';
import type { PipelineStage } from '../../types/pipeline';

/**
 * Канал ручного запуска: сегмент `Пайплайн | API | Чат`.
 *
 * `pipeline`/`undefined`/`null` — провенанс книги (`resolveStageChannel`),
 * `api`/`external` — принудительно для любого ручного запуска. Функции чистые,
 * поэтому проверяются таблицей — без рендера React.
 */

function makeStageFixture(partial: Partial<PipelineStage> & { id: string }): PipelineStage {
  return makeStage({
    agentId: 'writer',
    kind: 'prose',
    label: 'Этап',
    icon: 'pen',
    enabled: true,
    ...partial,
  });
}

function withChannel(channel: 'api' | 'external' | 'pipeline'): Book {
  return makeBook({
    generationConfig: {
      steps: ['plan'],
      targetChapterCount: 1,
      pauseBetweenChapters: false,
      channel,
    },
  });
}

describe('resolveManualStageChannel — сегмент канала', () => {
  it('«API» и «Чат» форсируют канал независимо от режима этапа и книги', () => {
    const externalStage = makeStageFixture({ id: 'ext', mode: 'external' });
    const apiStage = makeStageFixture({ id: 'api', mode: 'api' });

    expect(resolveManualStageChannel(externalStage, null, 'api')).toBe('api');
    expect(resolveManualStageChannel(apiStage, null, 'external')).toBe('external');
    // Канал прогона в книге тоже не перебивает явный выбор.
    expect(resolveManualStageChannel(apiStage, withChannel('external'), 'api')).toBe('api');
  });

  it('«Пайплайн», `null` и `undefined` работают по провенансу', () => {
    const stage = makeStageFixture({ id: 'ext', mode: 'external' });
    const book = makeBook();

    expect(resolveManualStageChannel(stage, book, 'pipeline')).toBe(
      resolveStageChannel(stage, book)
    );
    expect(resolveManualStageChannel(stage, book, null)).toBe(resolveStageChannel(stage, book));
    expect(resolveManualStageChannel(stage, book, undefined)).toBe(
      resolveStageChannel(stage, book)
    );
    expect(resolveManualStageChannel(stage, book)).toBe('external');
  });

  it('канал прогона в книге действует без явного выбора', () => {
    const stage = makeStageFixture({ id: 'api', mode: 'api' });

    expect(resolveManualStageChannel(stage, withChannel('external'))).toBe('external');
  });

  it('`auto` без ключа уводит в чат, явный API — в API', () => {
    const original = useSettingsStore.getState().hasKeyForProvider;
    useSettingsStore.setState({ hasKeyForProvider: () => false });
    const auto = makeStageFixture({ id: 'auto', mode: 'auto' });

    expect(resolveManualStageChannel(auto, null, 'pipeline')).toBe('external');
    expect(resolveManualStageChannel(auto, null, 'api')).toBe('api');

    useSettingsStore.setState({ hasKeyForProvider: original });
  });
});

describe('resolveManualStageChannel — сессионный выбор сильнее памяти', () => {
  /**
   * Память пары «книга+этап» (`getStageChannelChoice`) читает только главный CTA
   * и только в режиме «Пайплайн». Резолвер её не знает вовсе — именно поэтому
   * явный сегмент не может быть перебит памятью: это проверяется тем, что при
   * `external` канал один и тот же независимо от режима этапа и от книги.
   */
  it('«Чат» остаётся «Чат» там, где этап настроен на API, а книга — на API', () => {
    const stage = makeStageFixture({ id: 'text', mode: 'api' });
    const book = withChannel('api');

    expect(resolveManualStageChannel(stage, book, 'external')).toBe('external');
    // В режиме «Пайплайн» тот же этап идёт по провенансу — то есть в API.
    expect(resolveManualStageChannel(stage, book, 'pipeline')).toBe('api');
  });

  it('«API» остаётся «API» там, где этап и книга настроены на чат', () => {
    const stage = makeStageFixture({ id: 'text', mode: 'external' });

    expect(resolveManualStageChannel(stage, withChannel('external'), 'api')).toBe('api');
    expect(resolveManualStageChannel(stage, withChannel('external'), 'pipeline')).toBe('external');
  });
});

describe('resolveAgentChannel — служебные агенты слушаются сегмента', () => {
  const book = makeBook({
    pipeline: makePipeline({
      id: 'agent-channel-pipeline',
      name: 'Критик в чате',
      stages: [
        makeStage({ id: 'critique', agentId: 'critic', kind: 'analysis', mode: 'external' }),
      ],
    }),
  });

  it('в режиме «Пайплайн» решает этап агента', () => {
    expect(resolveAgentChannel(book, 'critic', 'pipeline')).toBe('external');
  });

  it('явный «API» перебивает внешний этап', () => {
    expect(resolveAgentChannel(book, 'critic', 'api')).toBe('api');
  });

  it('агент вне пайплайна тоже слушается сегмента', () => {
    expect(resolveAgentChannel(book, 'custom-1', 'external')).toBe('external');
    // Без явного выбора — настройка по умолчанию (`resolveDefaultStageChannel`).
    expect(resolveAgentChannel(book, 'custom-1', 'pipeline')).toBe(
      resolveAgentChannel(book, 'custom-1')
    );
  });

  it('в пайплайне видно этап критика', () => {
    expect(resolveRunStages(book).map(stage => stage.agentId)).toContain('critic');
  });
});
