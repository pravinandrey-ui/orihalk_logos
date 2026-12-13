import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DEFAULT_PROMPTS_VERSION } from '../../agents/prompts/version';
import { STORAGE_KEYS } from '../../utils/storageKeys';
import { stubWebStorage } from '../../test/helpers/storage';
import { asRecord, asString, readPath } from '../../utils/jsonValue';

/** Плоская запись агентов прежней схемы (до наборов промптов). */
const FLAT_AGENTS_VERSION = 1;

function readStoredAgents(): Record<string, unknown> {
  return JSON.parse(localStorage.getItem(STORAGE_KEYS.agents) as string).data;
}

function readStoredBase(): Record<string, unknown> {
  return asRecord(readPath(readStoredAgents(), ['sets', 'base'])) ?? {};
}

function writeStoredAgents(data: Record<string, unknown>): void {
  // Схема v1: все агенты плоским объектом, наборов ещё нет.
  localStorage.setItem(
    STORAGE_KEYS.agents,
    JSON.stringify({ version: FLAT_AGENTS_VERSION, data })
  );
}

beforeEach(() => {
  vi.resetModules();
  stubWebStorage();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useAgentStore: синхронизация промпта Outliner', () => {
  it('перезаписывает устаревший промпт Outliner и не трогает остальных агентов', async () => {
    writeStoredAgents({
      outliner: { systemPrompt: 'Старый промпт планировщика без названий.' },
      writer: { systemPrompt: 'Мой собственный промпт писателя' },
      __meta: { defaultsVersion: DEFAULT_PROMPTS_VERSION, limitsUnlimited: true },
    });

    const { useAgentStore } = await import('../useAgentStore');
    const base = useAgentStore.getState().configsBySet.base;

    expect(base.outliner.systemPrompt).toContain('НАЗВАНИЕ');
    expect(base.writer.systemPrompt).toBe('Мой собственный промпт писателя');
    expect(readPath(readStoredAgents(), ['__meta', 'outlinerPromptVersion'])).toBe(
      DEFAULT_PROMPTS_VERSION
    );
  });

  it('выполняется один раз: после синхронизации правки Outliner сохраняются', async () => {
    writeStoredAgents({ __meta: { defaultsVersion: DEFAULT_PROMPTS_VERSION, limitsUnlimited: true } });

    // Первая загрузка синхронизирует промпт и фиксирует маркер версии.
    await import('../useAgentStore');
    expect(asString(readPath(readStoredBase(), ['outliner', 'systemPrompt']))).toContain(
      'НАЗВАНИЕ'
    );

    // Пользователь правит промпт в наборе — набор `base` хранится внутри `sets`.
    const edited = readStoredAgents();
    const sets = asRecord(edited.sets) ?? {};
    const base = asRecord(sets.base) ?? {};
    writeStoredAgents({
      ...edited,
      sets: {
        ...sets,
        base: {
          ...base,
          outliner: {
            ...(asRecord(base.outliner) ?? {}),
            systemPrompt: 'Мой промпт Outliner, написанный под книгу',
          },
        },
      },
    });

    vi.resetModules();
    const { useAgentStore: reloaded } = await import('../useAgentStore');

    expect(reloaded.getState().configsBySet.base.outliner.systemPrompt).toBe(
      'Мой промпт Outliner, написанный под книгу'
    );
  });

  it('на чистой установке не пишет в хранилище лишний раз', async () => {
    await import('../useAgentStore');

    expect(localStorage.getItem(STORAGE_KEYS.agents)).toBeNull();
  });
});
