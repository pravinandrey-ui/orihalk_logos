import { describe, it, expect } from 'vitest';
import {
  buildSetConfigs,
  migrateAgentNamesV2ToV3,
  migrateAgentsV1ToV2,
  pruneSetConfigs,
} from '../agentConfigPersistence';
import { getPromptSetDefaults } from '../../agents/prompts/sets';
import type { AgentId, AgentConfig } from '../../types/agent';

/**
 * Хранение конфигов по наборам + прунинг.
 *
 * Семнадцать наборов нельзя писать целиком: полный комплект конфигов — это
 * сотни килобайт localStorage на каждое движение ползунка. Прунинг оставляет
 * только отличие от дефолтов набора, а `buildSetConfigs` дочитывает остальное.
 * Тест держит два свойства: запись без правок пуста и round-trip возвращает
 * ровно то, что было.
 */
function defaultsOf(setId: Parameters<typeof getPromptSetDefaults>[0]): Record<AgentId, AgentConfig> {
  return getPromptSetDefaults(setId);
}

describe('pruneSetConfigs', () => {
  it('набор без правок не пишется вовсе', () => {
    const pruned = pruneSetConfigs(defaultsOf('darkFantasy'), 'darkFantasy');
    expect(pruned).toEqual({});
    expect(JSON.stringify(pruned).length).toBeLessThan(10);
  });

  it('пишет только отличие от дефолтов набора', () => {
    const defaults = defaultsOf('darkFantasy');
    const edited: Record<AgentId, AgentConfig> = {
      ...defaults,
      writer: { ...defaults.writer, systemPrompt: 'Мой текст главы', temperature: 0.42 },
    };

    const pruned = pruneSetConfigs(edited, 'darkFantasy');
    expect(pruned.writer).toEqual({ systemPrompt: 'Мой текст главы', temperature: 0.42 });
    // Неизменённые агенты в запись не попадают: их дочитает buildSetConfigs.
    expect(pruned.editor).toBeUndefined();
    expect(pruned.outliner).toBeUndefined();
  });

  it('round-trip: prune → buildSetConfigs возвращает исходный набор', () => {
    const defaults = defaultsOf('horror');
    const edited: Record<AgentId, AgentConfig> = {
      ...defaults,
      writer: { ...defaults.writer, systemPrompt: 'Свой хоррор-текст' },
    };

    const rebuilt = buildSetConfigs(pruneSetConfigs(edited, 'horror'), 'horror');
    expect(rebuilt.writer.systemPrompt).toBe('Свой хоррор-текст');
    expect(rebuilt.writer.id).toBe('writer');
    expect(rebuilt.writer.builtIn).toBe(true);
    // Остальные тексты приходят из дефолтов набора, а не из базового набора.
    expect(rebuilt.editor.systemPrompt).toBe(defaults.editor.systemPrompt);
    expect(rebuilt.critic.systemPrompt).toBe(defaults.critic.systemPrompt);
  });

  it('правки базового набора не протекают в жанровый', () => {
    const base = defaultsOf('base');
    const edited: Record<AgentId, AgentConfig> = {
      ...base,
      writer: { ...base.writer, systemPrompt: 'Мой базовый текст' },
    };

    const prunedBase = pruneSetConfigs(edited, 'base');
    expect(prunedBase.writer).toEqual({ systemPrompt: 'Мой базовый текст' });

    const genre = buildSetConfigs(prunedBase, 'darkFantasy');
    expect(genre.writer.systemPrompt).not.toBe('Мой базовый текст');
    expect(genre.writer.systemPrompt).toBe(defaultsOf('darkFantasy').writer.systemPrompt);
  });

  it('сборник живёт в своей записи', () => {
    const collection = defaultsOf('collection');
    expect(pruneSetConfigs(collection, 'collection')).toEqual({});
    expect(buildSetConfigs({}, 'collection').writer.systemPrompt).toBe(
      collection.writer.systemPrompt
    );
  });
});

/**
 * Схема v3: у встроенных агентов русское имя без латинской скобки.
 *
 * Поле `name` в патче — часть продуктового текста: оно уезжает в шаблон обёртки
 * как `{{agentName}}`. Миграция снимает только совпавшее со старым каноном имя;
 * текст промпта, температура и имя, данное автором, остаются.
 */
describe('migrateAgentNamesV2ToV3', () => {
  it('снимает старое каноническое имя и оставляет правки промпта', () => {
    const migrated = migrateAgentNamesV2ToV3({
      sets: {
        base: {
          writer: { name: 'Мастер прозы (Writer)', systemPrompt: 'Мой текст', temperature: 0.42 },
        },
      },
      __meta: { defaultsVersion: 42 },
    });

    const base = (migrated.sets as Record<string, Record<string, unknown>>).base;
    expect(base.writer).toEqual({ systemPrompt: 'Мой текст', temperature: 0.42 });
    // Метаданные конверта не теряются.
    expect(migrated.__meta).toEqual({ defaultsVersion: 42 });
  });

  it('не трогает имя, данное автором', () => {
    const migrated = migrateAgentNamesV2ToV3({
      sets: { base: { writer: { name: 'Мой писатель' } } },
    });

    const base = (migrated.sets as Record<string, Record<string, unknown>>).base;
    expect(base.writer).toEqual({ name: 'Мой писатель' });
  });

  it('идемпотентна и терпит запись без наборов', () => {
    const once = migrateAgentNamesV2ToV3({
      sets: { collection: { critic: { name: 'Литературный критик (Critic)' } } },
    });
    const twice = migrateAgentNamesV2ToV3(once);
    expect(twice).toEqual(once);
    expect(migrateAgentNamesV2ToV3({})).toEqual({});
  });
});

describe('migrateAgentsV1ToV2', () => {
  it('плоская запись становится набором base', () => {
    const flat = { writer: { systemPrompt: 'старый текст' }, __meta: { defaultsVersion: 7 } };
    const result = migrateAgentsV1ToV2(flat);
    expect(result.migrated).toBe(true);
    expect(result.sets.base).toEqual({ writer: { systemPrompt: 'старый текст' } });
    expect(result.meta).toEqual({ defaultsVersion: 7 });
  });

  it('идемпотентна: запись со sets возвращается как есть', () => {
    const already = { sets: { base: { writer: { systemPrompt: 'x' } } }, __meta: {} };
    const result = migrateAgentsV1ToV2(already);
    expect(result.migrated).toBe(false);
    expect(result.sets).toEqual(already.sets);
  });
});
