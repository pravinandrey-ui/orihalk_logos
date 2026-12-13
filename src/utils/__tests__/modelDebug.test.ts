import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  MODEL_DEBUG_AGENTS,
  MODEL_DEBUG_AGENT_IDS,
  isModelDebugOn,
  modelDebugAgent,
} from '../modelDebug';
import { isProbeAgentId } from '../../data/modelDebugAgents';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { DEFAULT_AGENT_CONFIGS } from '../../agents/prompts/builtin';
import { META_AGENT_CONFIGS } from '../../agents/prompts/meta';
import { stubWebStorage } from '../../test/helpers/storage';

beforeEach(() => {
  stubWebStorage();
  useSettingsStore.getState().setModelDebug({ enabled: false, agents: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MODEL_DEBUG_AGENTS', () => {
  it('каждый агент описан один раз', () => {
    expect(new Set(MODEL_DEBUG_AGENT_IDS).size).toBe(MODEL_DEBUG_AGENTS.length);
  });

  it('у каждого есть имя и строка «что именно ждёт решения»', () => {
    for (const agent of MODEL_DEBUG_AGENTS) {
      expect(agent.label.trim().length).toBeGreaterThan(0);
      expect(agent.when.trim().length).toBeGreaterThan(0);
    }
  });

  it('агент отладки — существующий агент (этап или служебный), а не выдуманный id', () => {
    const known = new Set([
      ...Object.keys(META_AGENT_CONFIGS),
      ...Object.keys(DEFAULT_AGENT_CONFIGS),
    ]);
    for (const id of MODEL_DEBUG_AGENT_IDS) {
      expect(known.has(id)).toBe(true);
    }
  });

  it('только финализатор блокирует прогон', () => {
    const blocking = MODEL_DEBUG_AGENTS.filter(agent => agent.blocking).map(agent => agent.id);
    expect(blocking).toEqual(['finalizer']);
  });
});

describe('isModelDebugOn', () => {
  it('выключенный режим гасит отладку даже для отмеченного агента', () => {
    useSettingsStore.getState().setModelDebug({ enabled: false, agents: ['bibleCompactor'] });
    expect(isModelDebugOn('bibleCompactor')).toBe(false);
  });

  it('включённый режим без отметки агента ничего не отлаживает', () => {
    useSettingsStore.getState().setModelDebug({ enabled: true, agents: [] });
    expect(isModelDebugOn('bibleCompactor')).toBe(false);
  });

  it('включённый режим и отметка — отладка работает', () => {
    useSettingsStore.getState().setModelDebug({ enabled: true, agents: ['bibleCompactor'] });
    expect(isModelDebugOn('bibleCompactor')).toBe(true);
    expect(isModelDebugOn('finalizer')).toBe(false);
  });

  it('тумблер агента снимает и возвращает отметку', () => {
    const store = useSettingsStore.getState();
    store.setModelDebug({ enabled: true });
    store.toggleModelDebugAgent('chapterMeta');
    expect(isModelDebugOn('chapterMeta')).toBe(true);
    store.toggleModelDebugAgent('chapterMeta');
    expect(isModelDebugOn('chapterMeta')).toBe(false);
  });
});

describe('реестр как данные', () => {
  it('неизвестный id не даёт метаданных', () => {
    expect(modelDebugAgent('writer')).toBeUndefined();
    expect(modelDebugAgent('bibleCompactor')?.label).toBe('Сжатие Библии');
  });

  it('isProbeAgentId отбрасывает мусор', () => {
    expect(isProbeAgentId('bibleCompactor')).toBe(true);
    expect(isProbeAgentId('writer')).toBe(false);
    expect(isProbeAgentId('')).toBe(false);
    expect(isProbeAgentId(null)).toBe(false);
  });
});
