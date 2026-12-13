import { afterEach, describe, expect, it } from 'vitest';
import { makeBook } from '../../test/factories';
import { useManualChannelStore } from '../../stores/useManualChannelStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import {
  getSessionChannel,
  launchAgentChannel,
  launchMetaChannel,
  launchStageChannel,
  launchWorldChannel,
  sessionOrDefaultChannel,
} from '../launchChannel';
import type { Book, GenerationChannel } from '../../types/book';
import type { Pipeline, PipelineStage } from '../../types/pipeline';

/**
 * Шов «канал ручного запуска»: сессия рабочей зоны сильнее провенанса книги и
 * настройки приложения, а «Пайплайн» возвращает прежний порядок.
 *
 * Резолверы остаются чистыми — сессию в них приносит только этот модуль, поэтому
 * тест проверяет именно приоритет, а не повторяет тесты `pipelineResolve` и
 * `metaChannel`.
 */

function makeStage(partial: Partial<PipelineStage> & { id: string }): PipelineStage {
  return {
    agentId: 'writer',
    kind: 'prose',
    label: 'Этап',
    icon: 'pen',
    enabled: true,
    ...partial,
  };
}

function makePipeline(stages: PipelineStage[]): Pipeline {
  return { id: 'launch-pipeline', name: 'Пайплайн', stages };
}

const session = (channel: GenerationChannel) =>
  useManualChannelStore.setState({ channel });

const defaultChannel = useSettingsStore.getState().defaultStageChannel;
const defaultSession = useManualChannelStore.getState().channel;

afterEach(() => {
  useManualChannelStore.setState({ channel: defaultSession });
  useSettingsStore.setState({ defaultStageChannel: defaultChannel });
});

describe('getSessionChannel', () => {
  it('читает сегмент без подписки — решение принимается в момент клика', () => {
    session('external');
    expect(getSessionChannel()).toBe('external');
    session('pipeline');
    expect(getSessionChannel()).toBe('pipeline');
  });
});

describe('sessionOrDefaultChannel', () => {
  it('явный сегмент сильнее настройки приложения', () => {
    useSettingsStore.setState({ defaultStageChannel: 'api' });
    session('external');
    expect(sessionOrDefaultChannel()).toBe('external');

    useSettingsStore.setState({ defaultStageChannel: 'external' });
    session('api');
    expect(sessionOrDefaultChannel()).toBe('api');
  });

  it('«Пайплайн» — это «как настроено»', () => {
    session('pipeline');
    useSettingsStore.setState({ defaultStageChannel: 'api' });
    expect(sessionOrDefaultChannel()).toBe('api');

    useSettingsStore.setState({ defaultStageChannel: 'external' });
    expect(sessionOrDefaultChannel()).toBe('external');
  });
});

describe('launchStageChannel', () => {
  const stage = makeStage({ id: 'text', agentId: 'writer', mode: 'api' });

  it('сессия сильнее провенанса этапа и настроек', () => {
    useSettingsStore.setState({ defaultStageChannel: 'api' });
    const book: Book = makeBook({ pipeline: makePipeline([stage]) });

    session('external');
    expect(launchStageChannel(stage, book)).toBe('external');

    session('api');
    expect(launchStageChannel(stage, book)).toBe('api');
  });

  it('«Пайплайн» уважает канал прогона книги', () => {
    session('pipeline');
    const book = makeBook({
      pipeline: makePipeline([stage]),
      generationConfig: { channel: 'external' } as Book['generationConfig'],
    });
    expect(launchStageChannel(stage, book)).toBe('external');
  });
});

describe('launchAgentChannel и launchMetaChannel', () => {
  it('сессия сильнее провенанса книги', () => {
    const book = makeBook({
      generationConfig: { channel: 'api' } as Book['generationConfig'],
    });
    session('external');
    expect(launchAgentChannel(book, 'critic')).toBe('external');
    expect(launchMetaChannel(book, 'finalizer')).toBe('external');
  });

  it('явный канал прогона сильнее канала книги и настройки агента', () => {
    const book = makeBook({
      generationConfig: { channel: 'api' } as Book['generationConfig'],
    });
    // Так диалог непрерывного прогона передаёт выбранный «Чат»: служебный
    // паспорт не должен тайно тратить ключ API.
    expect(launchMetaChannel(book, 'chapterMeta', 'external')).toBe('external');
  });

  it('«Пайплайн» без провенанса сводит к настройке приложения', () => {
    session('pipeline');
    useSettingsStore.setState({ defaultStageChannel: 'external' });
    const book = makeBook();
    expect(launchMetaChannel(book, 'chapterMeta')).toBe('external');

    useSettingsStore.setState({ defaultStageChannel: 'api' });
    expect(launchMetaChannel(book, 'chapterMeta')).toBe('api');
    expect(launchAgentChannel(book, 'promptAdapter')).toBe('api');
  });
});

describe('launchWorldChannel', () => {
  const world = makeStage({ id: 'world', agentId: 'entityExtractor', kind: 'world', mode: 'api' });

  it('сессия «Чат» уводит «Мир» из API', () => {
    session('external');
    const book = makeBook({ pipeline: makePipeline([world]) });
    expect(launchWorldChannel(book)).toBe('external');
  });

  it('этапа «Мир» нет — канала нет', () => {
    session('api');
    const book = makeBook({ pipeline: makePipeline([makeStage({ id: 'text' })]) });
    expect(launchWorldChannel(book)).toBeNull();
  });
});
