import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ModelRouteUnavailableError,
  describeStageRoute,
  hasRouteCredentials,
  isModelRouteUnavailable,
  resolveAgentModelRoute,
  resolveCallRoute,
  resolveStageModelRoute,
  toCallTarget,
} from '../stageModelRouting';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Book } from '../../types/book';
import type { Pipeline, PipelineStage } from '../../types/pipeline';
import { stubWebStorage } from '../../test/helpers/storage';

function makeStage(partial: Partial<PipelineStage> & { id: string }): PipelineStage {
  return {
    agentId: 'entityExtractor',
    kind: 'world',
    label: 'Мир',
    icon: 'globe',
    enabled: true,
    ...partial,
  };
}

function makeBook(pipeline?: Pipeline): Book {
  return {
    id: 'book-1',
    title: 'Книга',
    genre: 'Фэнтези',
    synopsis: '',
    createdAt: 0,
    updatedAt: 0,
    entities: { characters: [], locations: [], items: [], plotLines: [] },
    chapters: [],
    pipeline,
  } as unknown as Book;
}

/** Чистые настройки: никаких ключей, ни локальной модели, резерва нет. */
function resetSettings() {
  const store = useSettingsStore.getState();
  for (const provider of ['openai', 'anthropic', 'gemini', 'deepseek', 'openrouter'] as const) {
    store.updateProviderConfig(provider, { apiKey: '' });
  }
  store.updateProviderConfig('local', { model: '', baseUrl: 'http://localhost:11434' });
  store.setDefaultProvider('deepseek');
  store.setFallbackProvider('none');
}

beforeEach(() => {
  stubWebStorage();
  resetSettings();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('resolveStageModelRoute', () => {
  it('без выбора возвращает «как в настройках»', () => {
    expect(resolveStageModelRoute(makeStage({ id: 'w' }))).toEqual({ primary: null, fallback: null });
  });

  it('читает основную модель и резерв этапа', () => {
    const stage = makeStage({
      id: 'w',
      model: { provider: 'local', model: 'qwen2.5:7b' },
      fallbackModel: { provider: 'openrouter', model: 'deepseek/deepseek-chat:free' },
    });
    const route = resolveStageModelRoute(stage);
    expect(route.primary).toEqual({ provider: 'local', model: 'qwen2.5:7b' });
    expect(route.fallback).toEqual({ provider: 'openrouter', model: 'deepseek/deepseek-chat:free' });
  });
});

describe('resolveAgentModelRoute', () => {
  it('берёт первый включённый этап с этим агентом', () => {
    const pipeline: Pipeline = {
      id: 'p',
      name: 'Прест',
      stages: [
        makeStage({ id: 'w1', agentId: 'entityExtractor', enabled: false, model: { provider: 'local', model: 'a' } }),
        makeStage({ id: 'w2', agentId: 'entityExtractor', model: { provider: 'local', model: 'b' } }),
        makeStage({ id: 'w3', agentId: 'entityExtractor', model: { provider: 'local', model: 'c' } }),
      ],
    };

    const route = resolveAgentModelRoute('entityExtractor', makeBook(pipeline));
    expect(route.primary).toEqual({ provider: 'local', model: 'b' });
  });

  it('нет этапа с агентом — работаем как в настройках', () => {
    expect(resolveAgentModelRoute('writer', makeBook())).toEqual({ primary: null, fallback: null });
  });

  it('запомненная модель агента побеждает, когда этапа нет', () => {
    useSettingsStore
      .getState()
      .rememberAgentModel('workSummarizer', { provider: 'local', model: 'qwen2.5:7b' });

    expect(resolveAgentModelRoute('workSummarizer', makeBook())).toEqual({
      primary: { provider: 'local', model: 'qwen2.5:7b' },
      fallback: null,
    });
  });

  it('внутри прогона сильнее этап: маршрут передают явно, память агента не мешает', () => {
    useSettingsStore
      .getState()
      .rememberAgentModel('entityExtractor', { provider: 'local', model: 'qwen2.5:7b' });
    const pipeline: Pipeline = {
      id: 'p',
      name: 'Прест',
      stages: [
        makeStage({ id: 'w', agentId: 'entityExtractor', model: { provider: 'openrouter', model: 'x' } }),
      ],
    };

    // Запоминание — про ручные вызовы; внутри этапа маршрут задаёт пайплайн.
    expect(resolveStageModelRoute(pipeline.stages[0]).primary).toEqual({
      provider: 'openrouter',
      model: 'x',
    });

    useSettingsStore.getState().forgetAgentModel('entityExtractor');
    expect(resolveAgentModelRoute('entityExtractor', makeBook(pipeline)).primary).toEqual({
      provider: 'openrouter',
      model: 'x',
    });
  });
});

describe('toCallTarget', () => {
  it('подменяет модель провайдера, сохраняя baseUrl локального сервера', () => {
    useSettingsStore.getState().updateProviderConfig('local', {
      model: 'старая-модель',
      baseUrl: 'http://localhost:1234/v1',
    });

    const target = toCallTarget({ provider: 'local', model: 'qwen2.5:7b' });
    expect(target.provider).toBe('local');
    expect(target.config.model).toBe('qwen2.5:7b');
    expect(target.config.baseUrl).toBe('http://localhost:1234/v1');
  });
});

describe('hasRouteCredentials', () => {
  it('локальная доступна, только если указана модель', () => {
    expect(hasRouteCredentials({ provider: 'local' })).toBe(false);
    useSettingsStore.getState().updateProviderConfig('local', { model: 'qwen2.5:7b' });
    expect(hasRouteCredentials({ provider: 'local' })).toBe(true);
    expect(hasRouteCredentials({ provider: 'local', model: 'llama3' })).toBe(true);
  });

  it('остальные провайдеры требуют непустой ключ', () => {
    expect(hasRouteCredentials({ provider: 'openrouter', model: 'x' })).toBe(false);
    useSettingsStore.getState().updateProviderConfig('openrouter', { apiKey: 'sk-or-v1-test' });
    expect(hasRouteCredentials({ provider: 'openrouter', model: 'x' })).toBe(true);
  });

  it('отсутствующий маршрут недоступен', () => {
    expect(hasRouteCredentials(null)).toBe(false);
  });
});

describe('resolveCallRoute', () => {
  it('без маршрута этапа берёт активного провайдера и глобальный резерв', () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'k', model: 'deepseek-chat' });
    useSettingsStore.getState().updateProviderConfig('openrouter', { apiKey: 'sk-or-v1', model: 'meta-llama/llama-3.3-70b-instruct:free' });
    useSettingsStore.getState().setDefaultProvider('deepseek');
    useSettingsStore.getState().setFallbackProvider('openrouter');

    const route = resolveCallRoute(null);
    expect(route.primary.provider).toBe('deepseek');
    expect(route.fallback?.provider).toBe('openrouter');
    expect(route.explicit).toBe(false);
  });

  it('локальная основная + резерв OpenRouter: резерв этапа важнее глобального', () => {
    useSettingsStore.getState().updateProviderConfig('openrouter', { apiKey: 'sk-or-v1' });
    useSettingsStore.getState().setDefaultProvider('deepseek');
    useSettingsStore.getState().setFallbackProvider('deepseek');

    const route = resolveCallRoute({
      primary: { provider: 'local', model: 'qwen2.5:7b' },
      fallback: { provider: 'openrouter', model: 'deepseek/deepseek-chat:free' },
    });

    expect(route.primary.provider).toBe('local');
    expect(route.primary.config.model).toBe('qwen2.5:7b');
    expect(route.fallback?.provider).toBe('openrouter');
    expect(route.fallback?.config.model).toBe('deepseek/deepseek-chat:free');
    expect(route.explicit).toBe(true);
  });

  it('резерв, совпадающий с основной моделью, отбрасывается', () => {
    const route = resolveCallRoute({
      primary: { provider: 'local', model: 'qwen2.5:7b' },
      fallback: { provider: 'local', model: 'qwen2.5:7b' },
    });

    expect(route.primary.provider).toBe('local');
    expect(route.fallback).toBeNull();
  });

  it('своя модель этапа без своего резерва не подменяется глобальным резервом', () => {
    useSettingsStore.getState().updateProviderConfig('deepseek', { apiKey: 'k' });
    useSettingsStore.getState().setFallbackProvider('deepseek');

    const route = resolveCallRoute({ primary: { provider: 'local', model: 'qwen2.5:7b' }, fallback: null });
    expect(route.fallback).toBeNull();
  });
});

describe('describeStageRoute', () => {
  it('подписывает выбранную модель и провайдера', () => {
    expect(describeStageRoute(null)).toBe('как в настройках');
    expect(describeStageRoute({ provider: 'local', model: 'qwen2.5:7b' })).toBe('Локальная · qwen2.5:7b');
    useSettingsStore.getState().updateProviderConfig('deepseek', { model: 'deepseek-chat' });
    expect(describeStageRoute({ provider: 'deepseek' })).toBe('DeepSeek · deepseek-chat');
  });
});

describe('ModelRouteUnavailableError', () => {
  it('распознаётся по типу и по имени (ошибка может пройти через обёртки)', () => {
    const typed = new ModelRouteUnavailableError('нет модели');
    expect(isModelRouteUnavailable(typed)).toBe(true);

    const wrapped = new Error('нет модели');
    wrapped.name = 'ModelRouteUnavailableError';
    expect(isModelRouteUnavailable(wrapped)).toBe(true);

    expect(isModelRouteUnavailable(new Error('другое'))).toBe(false);
    expect(isModelRouteUnavailable('строка')).toBe(false);
  });
});
