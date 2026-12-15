import { describe, it, expect, afterEach } from 'vitest';
import {
  EXTERNAL_CHATS,
  DEFAULT_EXTERNAL_CHAT_ID,
  getChatsByAvailability,
  getExternalChat,
  chatProseScore,
  getRecommendedChats,
  isChatLink,
} from '../../data/externalChats';
import {
  resolveRunStages,
  resolveEffectivePipeline,
  resolveExternalStages,
  resolveRunChannel,
  resolveStageChannel,
  resolveStageMode,
  resolveWorldChannel,
  stageChannelForRun,
  stageExternalChatId,
} from '../pipelineResolve';
import { DEFAULT_STAGE_CHANNEL, useSettingsStore } from '../../stores/useSettingsStore';
import { usePipelineStore, initialPipelines } from '../../stores/usePipelineStore';
import type { Book } from '../../types/book';
import type { PipelineStage, StageMode } from '../../types/pipeline';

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

function makeBook(partial: Partial<Book> = {}): Book {
  return {
    id: 'b1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: 'Синопсис',
    createdAt: 0,
    updatedAt: 0,
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [],
    ...partial,
  } as Book;
}

const preset = (id: string) => initialPipelines.find(p => p.id === id)!;

afterEach(() => {
  usePipelineStore.setState({ activePresetId: 'default' });
  useSettingsStore.setState({ defaultStageChannel: DEFAULT_STAGE_CHANNEL });
});

describe('external chats registry', () => {
  it('exposes 32 chats split 26 / 6 by availability', () => {
    expect(EXTERNAL_CHATS).toHaveLength(32);
    expect(getChatsByAvailability('ru')).toHaveLength(26);
    expect(getChatsByAvailability('restricted')).toHaveLength(6);
  });

  it('uses unique ids and links only where a site exists', () => {
    expect(new Set(EXTERNAL_CHATS.map(c => c.id)).size).toBe(32);
    for (const chat of EXTERNAL_CHATS) {
      expect(chat.url.length).toBeGreaterThan(0);
      if (isChatLink(chat)) expect(chat.url.startsWith('https://')).toBe(true);
    }
  });

  it('describes every chat and keeps them all free', () => {
    for (const chat of EXTERNAL_CHATS) {
      expect(chat.freeTier).toBe(true);
      expect(chat.ownerCountry.length).toBeGreaterThan(0);
      expect(chat.bestFor.length).toBeGreaterThan(0);
      expect(chat.languages.length).toBeGreaterThan(0);
    }
  });

  it('resolves a chat by id and falls back to the default', () => {
    expect(getExternalChat('kimi').name).toBe('Kimi');
    expect(getExternalChat('unknown-id').id).toBe(DEFAULT_EXTERNAL_CHAT_ID);
  });

  it('recommends chats for an agent, directly-available first', () => {
    const forWriter = getRecommendedChats('writer');

    expect(forWriter.length).toBeGreaterThan(0);
    expect(forWriter.every(c => c.bestFor.includes('writer'))).toBe(true);

    const firstRestricted = forWriter.findIndex(c => c.availability === 'restricted');
    if (firstRestricted !== -1) {
      expect(
        forWriter.slice(firstRestricted).every(c => c.availability === 'restricted')
      ).toBe(true);
    }

    // Внутри доступной группы — по убыванию применимости к прозе.
    const available = forWriter.filter(c => c.availability === 'ru');
    const scores = available.map(chatProseScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });
});

describe('stage mode resolution', () => {
  it('treats a missing mode as plain API', () => {
    expect(resolveStageMode(makeStage({ id: 'a' }))).toBe('api');
    expect(resolveStageMode(makeStage({ id: 'b', mode: 'external' }))).toBe('external');
  });

  it('resolves auto by the presence of an API key', () => {
    const original = useSettingsStore.getState().hasKeyForProvider;
    const auto = makeStage({ id: 'auto', mode: 'auto' });

    useSettingsStore.setState({ hasKeyForProvider: () => true });
    expect(resolveStageMode(auto)).toBe('api');

    useSettingsStore.setState({ hasKeyForProvider: () => false });
    expect(resolveStageMode(auto)).toBe('external');

    useSettingsStore.setState({ hasKeyForProvider: original });
  });

  it('defaults the external chat and hides it for API mode', () => {
    expect(stageExternalChatId(makeStage({ id: 'a', mode: 'api' }))).toBeNull();
    expect(stageExternalChatId(makeStage({ id: 'b', mode: 'external' }))).toBe(
      DEFAULT_EXTERNAL_CHAT_ID
    );
    expect(stageExternalChatId(makeStage({ id: 'c', mode: 'external', externalChatId: 'qwen' }))).toBe(
      'qwen'
    );
  });
});

describe('run channel resolution', () => {
  it('defaults to "pipeline" for old books without the field', () => {
    expect(resolveRunChannel(makeBook())).toBe('pipeline');
    expect(
      resolveRunChannel(
        makeBook({
          generationConfig: { steps: ['plan'], targetChapterCount: 1, pauseBetweenChapters: false },
        })
      )
    ).toBe('pipeline');
    expect(resolveRunChannel(null)).toBe('pipeline');
  });

  it('reads the explicit channel from the generation config', () => {
    const book = makeBook({
      generationConfig: {
        steps: ['plan'],
        targetChapterCount: 1,
        pauseBetweenChapters: false,
        channel: 'external',
      },
    });
    expect(resolveRunChannel(book)).toBe('external');
  });

  it('"pipeline" respects the per-stage mode (backward compatibility)', () => {
    const api = makeStage({ id: 'api', mode: 'api' });
    const external = makeStage({ id: 'ext', mode: 'external' });
    const legacy = makeStage({ id: 'legacy' });

    expect(stageChannelForRun(api, 'pipeline')).toBe('api');
    expect(stageChannelForRun(external, 'pipeline')).toBe('external');
    expect(stageChannelForRun(legacy, 'pipeline')).toBe('api');
  });

  it('"pipeline" still resolves `auto` by the presence of an API key', () => {
    const original = useSettingsStore.getState().hasKeyForProvider;
    const auto = makeStage({ id: 'auto', mode: 'auto' });

    useSettingsStore.setState({ hasKeyForProvider: () => true });
    expect(stageChannelForRun(auto, 'pipeline')).toBe('api');

    useSettingsStore.setState({ hasKeyForProvider: () => false });
    expect(stageChannelForRun(auto, 'pipeline')).toBe('external');

    useSettingsStore.setState({ hasKeyForProvider: original });
  });

  it('"api" forces every stage through the provider', () => {
    expect(stageChannelForRun(makeStage({ id: 'a', mode: 'external' }), 'api')).toBe('api');
    expect(stageChannelForRun(makeStage({ id: 'b', mode: 'auto' }), 'api')).toBe('api');
    expect(stageChannelForRun(makeStage({ id: 'c' }), 'api')).toBe('api');
  });

  it('"external" forces every stage into the external chat', () => {
    expect(stageChannelForRun(makeStage({ id: 'a', mode: 'api' }), 'external')).toBe('external');
    expect(stageChannelForRun(makeStage({ id: 'b', mode: 'auto' }), 'external')).toBe('external');
    expect(stageChannelForRun(makeStage({ id: 'c' }), 'external')).toBe('external');
  });
});

describe('resolveStageChannel — единая точка маршрутизации этапа', () => {
  it('без книги ведёт себя как «pipeline»', () => {
    expect(resolveStageChannel(makeStage({ id: 'a' }), null)).toBe('api');
    expect(resolveStageChannel(makeStage({ id: 'b', mode: 'external' }), null)).toBe('external');
  });

  it('канал прогона важнее режима этапа', () => {
    const externalRun = makeBook({
      generationConfig: {
        steps: ['plan'],
        targetChapterCount: 1,
        pauseBetweenChapters: false,
        channel: 'external',
      },
    });
    expect(resolveStageChannel(makeStage({ id: 'a', mode: 'api' }), externalRun)).toBe('external');

    const apiRun = makeBook({
      generationConfig: {
        steps: ['plan'],
        targetChapterCount: 1,
        pauseBetweenChapters: false,
        channel: 'api',
      },
    });
    expect(resolveStageChannel(makeStage({ id: 'b', mode: 'external' }), apiRun)).toBe('api');
  });

  it('старая книга без канала уважает режим этапа', () => {
    const legacy = makeBook();

    expect(resolveStageChannel(makeStage({ id: 'api', mode: 'api' }), legacy)).toBe('api');
    expect(resolveStageChannel(makeStage({ id: 'ext', mode: 'external' }), legacy)).toBe(
      'external'
    );
  });

  it('сводится к паре resolveRunChannel + stageChannelForRun', () => {
    const book = makeBook();
    const stage = makeStage({ id: 'ext', mode: 'external' });

    expect(resolveStageChannel(stage, book)).toBe(
      stageChannelForRun(stage, resolveRunChannel(book))
    );
  });
});

describe('effective pipeline resolution', () => {
  const legacyBook = makeBook({
    pipeline: {
      id: 'book',
      name: 'Книжный',
      stages: [makeStage({ id: 'plan', agentId: 'outliner', kind: 'plan', icon: 'plan' })],
    },
  });

  it('fills mode and external chat for legacy stages', () => {
    const stage = resolveEffectivePipeline(legacyBook).stages[0];
    // Режим не задан — подставляется дефолт настроек («молча в API» больше не
    // ходим), внешний чат — «про запас» на случай переключения в `external`.
    expect(stage).toMatchObject({
      mode: DEFAULT_STAGE_CHANNEL,
      externalChatId: DEFAULT_EXTERNAL_CHAT_ID,
    });
  });

  it('splits external stages after auto resolution', () => {
    const book = makeBook({
      pipeline: {
        id: 'mix',
        name: 'Смешанный',
        stages: [
          makeStage({ id: 'plan', mode: 'api' }),
          makeStage({ id: 'text', mode: 'external', externalChatId: 'kimi' }),
        ],
      },
    });
    const external = resolveExternalStages(book);
    expect(external.map(s => s.id)).toEqual(['text']);
    expect(resolveRunStages(book).map(s => s.mode)).toEqual(['api', 'external']);
  });

  it('does not gate non-legacy stages by the legacy steps list', () => {
    usePipelineStore.setState({ activePresetId: 'economy' });
    const book = makeBook({
      generationConfig: {
        steps: ['plan', 'text', 'world'],
        targetChapterCount: 1,
        pauseBetweenChapters: false,
      },
    });

    const ids = resolveRunStages(book).map(s => s.id);
    // Новые этапы смешанного режима проходят, «старые» вне списка — нет.
    expect(ids).toContain('editor');
    expect(ids).toContain('continuity');
    expect(ids).not.toContain('critique');
    expect(ids).not.toContain('revision');
  });
});

describe('resolveWorldChannel — канал «Мира» решает API-вызов', () => {
  const withWorld = (mode: StageMode | undefined, extras: Partial<Book> = {}) =>
    makeBook({
      pipeline: {
        id: 'world-book',
        name: 'Книга с миром',
        stages: [
          makeStage({ id: 'text', kind: 'prose' }),
          makeStage({
            id: 'world',
            agentId: 'entityExtractor',
            kind: 'world',
            icon: 'globe',
            mode,
          }),
        ],
      },
      ...extras,
    });

  it('без этапа «Мир» канала нет', () => {
    const book = makeBook({
      pipeline: { id: 'no-world', name: 'Без мира', stages: [makeStage({ id: 'text' })] },
    });
    expect(resolveWorldChannel(book)).toBeNull();
  });

  it('зовёт API только за этапом в режиме «API»', () => {
    expect(resolveWorldChannel(withWorld('api'))).toBe('api');
    expect(resolveWorldChannel(withWorld('external'))).toBe('external');
    // Режим не задан — решает дефолт настроек, а не «молча API».
    useSettingsStore.setState({ defaultStageChannel: 'api' });
    expect(resolveWorldChannel(withWorld(undefined))).toBe('api');
    useSettingsStore.setState({ defaultStageChannel: DEFAULT_STAGE_CHANNEL });
    expect(resolveWorldChannel(withWorld(undefined))).toBe('external');
  });

  it('выключенный «Мир» ничего не обслуживает, а канал прогона важнее режима', () => {
    const disabled = makeBook({
      pipeline: {
        id: 'disabled-world',
        name: 'Мир выключен',
        stages: [
          makeStage({
            id: 'world',
            agentId: 'entityExtractor',
            kind: 'world',
            icon: 'globe',
            enabled: false,
          }),
        ],
      },
    });
    expect(resolveWorldChannel(disabled)).toBeNull();

    const forced = withWorld('api', {
      generationConfig: {
        steps: ['plan'],
        targetChapterCount: 1,
        pauseBetweenChapters: false,
        channel: 'external',
      },
    });
    expect(resolveWorldChannel(forced)).toBe('external');
  });
});

describe('mixed-mode presets', () => {
  it('keeps the classic presets on API mode', () => {
    for (const id of ['default', 'fast', 'deep']) {
      expect(preset(id).stages.every(s => (s.mode ?? 'api') === 'api')).toBe(true);
    }
  });

  it('pushes text agents to external chats in "economy"', () => {
    const stages = preset('economy').stages;
    const modeOf = (agentId: string) => stages.find(s => s.agentId === agentId)!.mode;
    expect(modeOf('writer')).toBe('external');
    expect(modeOf('editor')).toBe('external');
    expect(modeOf('reviser')).toBe('external');
    expect(modeOf('outliner')).toBe('external');
    expect(modeOf('betaReader')).toBe('external');
    expect(modeOf('entityExtractor')).toBe('api');
    expect(modeOf('critic')).toBe('api');
    expect(stages.every(s => s.enabled)).toBe(true);
  });

  it('keeps the fully free preset free of API calls on every stage', () => {
    const free = preset('free');
    expect(free.stages).toHaveLength(8);
    expect(free.stages.every(s => s.mode === 'external' && s.enabled)).toBe(true);
    expect(free.description).toBeTruthy();
  });

  // «Мир» обязан идти последним *среди этапов, которые есть*: иначе Библия
  // останется на доработочном тексте. У «Проверки рукописи» мира нет вовсе —
  // она только читает готовый текст и ничего не обновляет.
  it('ends every built-in preset that updates the bible with the world stage', () => {
    for (const pipeline of initialPipelines) {
      const ids = pipeline.stages.map(s => s.id);
      if (!ids.includes('world')) continue;
      expect(ids[ids.length - 1], pipeline.id).toBe('world');
    }
  });

  it('runs everything through the API in the premium preset', () => {
    expect(preset('premium').stages.every(s => s.mode === 'api' && s.enabled)).toBe(true);
  });
});

// Оценка стоимости этапа живёт в `stageCost.test.ts`: один факт — одно место.
