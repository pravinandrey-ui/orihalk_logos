import { describe, it, expect } from 'vitest';
import {
  AGENTS_SCHEMA_VERSION,
  API_STATS_SCHEMA_VERSION,
  LIBRARY_SCHEMA_VERSION,
  PIPELINES_SCHEMA_VERSION,
  SETTINGS_SCHEMA_VERSION,
  THEME_SCHEMA_VERSION,
  migrateApiStats,
  migrateApiStatsV1ToV2,
  migrateApiStatsV2ToV3,
  migrateLibrary,
  migratePipelines,
} from '../storageMigrations';
import { LEGACY_PIPELINES_V2 } from '../../data/legacyPipelinesV2';
import { LEGACY_DEEP_V7 } from '../../data/legacyPipelinesV7';
import type { Pipeline } from '../../types/pipeline';
import { initialPipelines } from '../../stores/usePipelineStore';
import { STORAGE_KEYS, bookKey } from '../storageKeys';
import { readPath } from '../jsonValue';

it('v11 включает критику и ревизию только в неизменённом базовом пресете', () => {
  const preset = initialPipelines.find(p => p.id === 'default')!;
  const old = {
    ...preset, name: 'План, текст, мир',
    stages: preset.stages.map(stage => ({
      ...stage, enabled: !['critique', 'revision'].includes(stage.id),
    })),
  };
  const migrate = () => migratePipelines({ pipelines: [old] }, 10, initialPipelines).pipelines[0];
  expect(migrate().stages.filter(stage => stage.enabled).map(stage => stage.id))
    .toEqual(['plan', 'text', 'critique', 'revision', 'world']);
  old.stages[1].temperature = 0;
  expect(migrate().stages[1].temperature).toBe(0);
  expect(migrate().stages[2].enabled).toBe(false);
});

describe('реестр ключей', () => {
  it('все живые ключи — под текущим брендом', () => {
    expect(STORAGE_KEYS.booksIndex).toBe('orichalc-logos-books-index');
    expect(STORAGE_KEYS.bookPrefix).toBe('book_');
    expect(bookKey('abc')).toBe('book_abc');
    expect(STORAGE_KEYS.agents).toBe('orichalc-logos-agent-prompts');
    expect(STORAGE_KEYS.settings).toBe('orichalc-logos-api-settings-v2');
    expect(STORAGE_KEYS.apiKeys).toBe('orichalc-logos-api-keys-v2');
    expect(STORAGE_KEYS.theme).toBe('orichalc-logos-theme');
    expect(STORAGE_KEYS.pipelines).toBe('orichalc-logos-pipelines');
    expect(STORAGE_KEYS.apiStats).toBe('orichalc-logos-api-stats');
    expect(STORAGE_KEYS.workspaceOnboarded).toBe('orichalc-logos-workspace-onboarded-v1');
    expect(STORAGE_KEYS.apiKeyToastShown).toBe('orichalc-logos-api-key-toast-shown-v1');
  });
});

describe('версии схем', () => {
  it('объявлены текущими значениями', () => {
    expect(SETTINGS_SCHEMA_VERSION).toBe(2);
    // Итерация 148: имена встроенных агентов без латинской скобки (схема 3).
    expect(AGENTS_SCHEMA_VERSION).toBe(3);
    expect(THEME_SCHEMA_VERSION).toBe(1);
    // Пин держит бамп: итерация 99 подняла схему пайплайнов до 7 (встроенные
    // пресеты стали неизменяемыми), итерация 145 — до 8 («Глубокий» = восемь
    // этапов), итерация 148 — до 9 (человеческие имена и описания), v10 —
    // «Лёгкий 20/80» появляется аддитивно у старых установок.
    expect(PIPELINES_SCHEMA_VERSION).toBe(11);
    expect(API_STATS_SCHEMA_VERSION).toBe(4);
    expect(LIBRARY_SCHEMA_VERSION).toBe(3);
  });
});

describe('миграция пайплайнов v1 -> v2', () => {
  it('каждому этапу даёт режим API и внешний чат по умолчанию', () => {
    const migrated = migratePipelines(
      {
        pipelines: [
          {
            id: 'default',
            name: 'Классический',
            stages: [{ id: 'plan', agentId: 'outliner', enabled: true }],
          },
        ],
        activePresetId: 'default',
      },
      1
    );

    expect(migrated.activePresetId).toBe('default');
    expect(migrated.pipelines[0].stages[0]).toMatchObject({
      mode: 'api',
      externalChatId: 'deepseek',
    });
  });

  it('сохраняет уже проставленный режим и терпит пустую нагрузку', () => {
    const migrated = migratePipelines(
      {
        pipelines: [
          {
            id: 'p1',
            name: 'Смешанный',
            stages: [{ id: 'text', agentId: 'writer', mode: 'external', externalChatId: 'kimi' }],
          },
        ],
        activePresetId: 'p1',
      },
      1
    );
    expect(migrated.pipelines[0].stages[0]).toMatchObject({
      mode: 'external',
      externalChatId: 'kimi',
    });

    const empty = migratePipelines(undefined);
    expect(empty).toEqual({ pipelines: [], activePresetId: 'default' });
  });

  it('не трогает нагрузку статистики API', () => {
    const stats = { totalRequests: 3, history: [] };
    expect(migrateApiStatsV1ToV2(stats)).toBe(stats);
  });
});

describe('миграция пайплайнов v2 -> v3', () => {
  const legacy = LEGACY_PIPELINES_V2.default;

  it('переносит «Мир» в конец нетронутого встроенного пресета', () => {
    const migrated = migratePipelines(
      { pipelines: [{ ...legacy }], activePresetId: 'default' },
      2,
      initialPipelines
    );

    expect(migrated.pipelines[0].stages.map(s => s.id)).toEqual([
      'plan',
      'text',
      'critique',
      'revision',
      'world',
    ]);
  });

  it('имя, которое дал пресету автор, уезжает в копию, а канон остаётся каноном', () => {
    const migrated = migratePipelines(
      { pipelines: [{ ...legacy, name: 'Мой классический' }], activePresetId: 'default' },
      2,
      initialPipelines
    );

    // Шаг v7 не выбрасывает чужие правки: расхождение с каноном становится
    // копией `default_copy`, а встроенный пресет возвращается к стандарту.
    expect(migrated.pipelines.find(pipeline => pipeline.id === 'default_copy')?.name).toBe(
      'Мой классический (копия)'
    );
    expect(migrated.pipelines.find(pipeline => pipeline.id === 'default')?.name).toBe(
      'План, текст, критика, ревизия, мир'
    );
  });

  it('правку этапов не выбрасывает: она уезжает в копию, канон остаётся каноном', () => {
    const edited = {
      ...legacy,
      stages: legacy.stages.map(s => (s.id === 'text' ? { ...s, mode: 'external' as const } : s)),
    };
    const migrated = migratePipelines(
      { pipelines: [edited], activePresetId: 'default' },
      2,
      initialPipelines
    );

    // Шаг v7 восстановил канон, а режим, который выставил автор, живёт в копии —
    // правка не потеряна и не переписала встроенный пресет.
    const copy = migrated.pipelines.find(pipeline => pipeline.id === 'default_copy')!;
    expect(copy.stages.map(s => s.id)).toEqual(legacy.stages.map(s => s.id));
    expect(copy.stages[1].mode).toBe('external');
  });

  it('превращает нетронутый бесплатный пресет в полностью внешний', () => {
    const migrated = migratePipelines(
      { pipelines: [LEGACY_PIPELINES_V2.free], activePresetId: 'free' },
      2,
      initialPipelines
    );

    expect(migrated.pipelines[0].stages.every(s => s.mode === 'external' && s.enabled)).toBe(true);
  });

  it('не трогает пресеты, когда схема уже текущая', () => {
    const migrated = migratePipelines(
      { pipelines: [{ ...legacy }], activePresetId: 'default' },
      PIPELINES_SCHEMA_VERSION,
      initialPipelines
    );

    expect(migrated.pipelines[0].stages.map(s => s.id)).toEqual(legacy.stages.map(s => s.id));
  });
});

describe('миграция пайплайнов v4 -> v5: редактура после ревизии', () => {
  /** Пресет «Премиум» в старом порядке: редактура до ревизии. */
  const oldPremium = {
    id: 'premium',
    name: 'Премиум (всё через API)',
    stages: [
      { id: 'plan', agentId: 'outliner', kind: 'plan', label: 'План', icon: 'plan', enabled: true },
      { id: 'text', agentId: 'writer', kind: 'prose', label: 'Текст', icon: 'pen', enabled: true },
      { id: 'editor', agentId: 'editor', kind: 'revision', label: 'Редактура', icon: 'wand', enabled: true },
      { id: 'revision', agentId: 'reviser', kind: 'revision', label: 'Ревизия', icon: 'wand', enabled: true },
      { id: 'world', agentId: 'entityExtractor', kind: 'world', label: 'Мир', icon: 'globe', enabled: true },
    ],
  } as Pipeline;

  it('переставляет редактуру после ревизии у встроенного пресета', () => {
    const migrated = migratePipelines(
      { pipelines: [oldPremium], activePresetId: 'premium' },
      4,
      initialPipelines
    );

    // Перестановка v5 видна в копии: шаг v7 вернул встроенному пресету канон
    // («Премиум» — восемь этапов), а старый пятишаговый состав с редактурой
    // после ревизии остался автору как `premium_copy`.
    const copy = migrated.pipelines.find(pipeline => pipeline.id === 'premium_copy')!;
    expect(copy.stages.map(s => s.agentId)).toEqual([
      'outliner',
      'writer',
      'reviser',
      'editor',
      'entityExtractor',
    ]);
  });

  it('идемпотентна: повторный прогон даёт тот же порядок', () => {
    const once = migratePipelines({ pipelines: [oldPremium], activePresetId: 'premium' }, 4, initialPipelines);
    const twice = migratePipelines({ pipelines: once.pipelines, activePresetId: 'premium' }, 4, initialPipelines);

    expect(twice.pipelines[0].stages.map(s => s.id)).toEqual(once.pipelines[0].stages.map(s => s.id));
  });

  it('не трогает пользовательский пресет и книжное переопределение', () => {
    const custom = { ...oldPremium, id: 'pipe_custom' };
    const migrated = migratePipelines(
      { pipelines: [custom], activePresetId: 'pipe_custom' },
      4,
      initialPipelines
    );

    expect(migrated.pipelines[0].stages.map(s => s.id)).toEqual([
      'plan',
      'text',
      'editor',
      'revision',
      'world',
    ]);
  });
});

/**
 * v8: «Глубокий (полный)» — восемь этапов, а не пятишаговый `DEFAULT_PIPELINE`.
 *
 * Правило то же, что у v3 и v7: канон восстанавливается только у нетронутого
 * пресета, правленый не переписывается, шаг идемпотентен.
 */
describe('миграция пайплайнов v7 -> v8: «Глубокий (полный)»', () => {
  const editedDeep: Pipeline = {
    ...LEGACY_DEEP_V7,
    stages: LEGACY_DEEP_V7.stages.map(stage =>
      stage.id === 'critique' ? { ...stage, label: 'Критика (моя)' } : { ...stage }
    ),
  };

  it('нетронутый пресет получает все восемь этапов', () => {
    const migrated = migratePipelines(
      { pipelines: [{ ...LEGACY_DEEP_V7 }], activePresetId: 'deep' },
      7,
      initialPipelines
    );

    const deep = migrated.pipelines.find(pipeline => pipeline.id === 'deep')!;
    expect(deep.stages.map(stage => stage.id)).toEqual([
      'plan',
      'text',
      'continuity',
      'beta',
      'critique',
      'revision',
      'editor',
      'world',
    ]);
    expect(deep.stages.every(stage => stage.enabled)).toBe(true);
    // Лишней копии из правок не появляется: пресет никто не трогал.
    expect(migrated.pipelines.some(pipeline => pipeline.id === 'deep_copy')).toBe(false);
    // Имя приходит из канона: шаг v9 переименовал встроенные пресеты.
    expect(deep.name).toBe('Глубокий');
  });

  it('имя, данное автором, сохраняется в копии', () => {
    const migrated = migratePipelines(
      { pipelines: [{ ...LEGACY_DEEP_V7, name: 'Мой глубокий' }], activePresetId: 'deep' },
      7,
      initialPipelines
    );

    expect(migrated.pipelines.find(pipeline => pipeline.id === 'deep')!.name).toBe('Глубокий');
    expect(migrated.pipelines.find(pipeline => pipeline.id === 'deep_copy')!.name).toBe(
      'Мой глубокий (копия)'
    );
  });

  it('правленый пресет остаётся как есть', () => {
    const migrated = migratePipelines(
      { pipelines: [editedDeep], activePresetId: 'deep' },
      7,
      initialPipelines
    );

    const deep = migrated.pipelines.find(pipeline => pipeline.id === 'deep')!;
    expect(deep.stages.map(stage => stage.id)).toEqual(LEGACY_DEEP_V7.stages.map(stage => stage.id));
    expect(deep.stages.find(stage => stage.id === 'critique')!.label).toBe('Критика (моя)');
  });

  it('правки правленого пресета уезжают в deep_copy шагом v7', () => {
    const migrated = migratePipelines(
      { pipelines: [editedDeep], activePresetId: 'deep' },
      6,
      initialPipelines
    );

    const copy = migrated.pipelines.find(pipeline => pipeline.id === 'deep_copy');
    expect(copy?.stages.find(stage => stage.id === 'critique')?.label).toBe('Критика (моя)');
    const deep = migrated.pipelines.find(pipeline => pipeline.id === 'deep')!;
    expect(deep.stages).toHaveLength(8);
  });

  it('идемпотентна: второе применение ничего не меняет', () => {
    const once = migratePipelines(
      { pipelines: [{ ...LEGACY_DEEP_V7 }], activePresetId: 'deep' },
      7,
      initialPipelines
    );
    const twice = migratePipelines(
      { pipelines: once.pipelines, activePresetId: 'deep' },
      PIPELINES_SCHEMA_VERSION,
      initialPipelines
    );

    expect(twice.pipelines).toEqual(once.pipelines);
  });
});

/**
 * v9: имена и описания встроенных пресетов — из канона.
 *
 * Меняются только `name` и `description` встроенных id: этапы, `workTypes` и
 * копии `<id>_copy` не трогаются, иначе миграция «доредактировала» бы работу
 * автора. Шаг идемпотентен.
 */
describe('миграция пайплайнов v8 -> v9: имена и описания', () => {
  const premium = initialPipelines.find(preset => preset.id === 'premium')!;
  const oldPremium: Pipeline = {
    ...premium,
    name: 'Премиум (всё через API)',
    description: 'План → Текст → Непрерывность → Бета-отзыв → Критика → Ревизия → Редактура → Мир',
    stages: premium.stages.map(stage => ({ ...stage })),
  };

  it('переименовывает встроенный пресет и не трогает его этапы', () => {
    const migrated = migratePipelines(
      { pipelines: [oldPremium], activePresetId: 'premium' },
      8,
      initialPipelines
    );

    const migratedPremium = migrated.pipelines.find(pipeline => pipeline.id === 'premium')!;
    expect(migratedPremium.name).toBe('Премиум');
    expect(migratedPremium.description).toBe(
      'Все восемь этапов через API-провайдера, без ручных вставок'
    );
    expect(migratedPremium.stages).toEqual(oldPremium.stages);
  });

  it('не трогает копию встроенного и свой пресет', () => {
    const copy: Pipeline = { ...oldPremium, id: 'premium_copy', name: 'Мой премиум' };
    const custom: Pipeline = { ...oldPremium, id: 'pipe_mine', name: 'Свой контур' };
    const migrated = migratePipelines(
      { pipelines: [oldPremium, copy, custom], activePresetId: 'pipe_mine' },
      8,
      initialPipelines
    );

    expect(migrated.pipelines.find(pipeline => pipeline.id === 'premium_copy')!.name).toBe(
      'Мой премиум'
    );
    expect(migrated.pipelines.find(pipeline => pipeline.id === 'pipe_mine')!.name).toBe(
      'Свой контур'
    );
  });

  it('идемпотентна: второй прогон ничего не меняет', () => {
    const once = migratePipelines(
      { pipelines: [oldPremium], activePresetId: 'premium' },
      8,
      initialPipelines
    );
    const twice = migratePipelines(
      { pipelines: once.pipelines, activePresetId: 'premium' },
      PIPELINES_SCHEMA_VERSION,
      initialPipelines
    );

    expect(twice.pipelines).toEqual(once.pipelines);
  });
});

/**
 * v10: «Лёгкий 20/80» появляется аддитивно.
 *
 * Добавляется только отсутствующий по id встроенный пресет: свои пресеты и
 * копии не трогаются, повторный прогон ничего не меняет.
 */
describe('миграция пайплайнов v9 -> v10: лёгкий пресет', () => {
  const withoutLean = initialPipelines.filter(preset => preset.id !== 'lean');

  it('добавляет «Лёгкий 20/80» старой установке', () => {
    const migrated = migratePipelines(
      { pipelines: withoutLean, activePresetId: 'default' },
      9,
      initialPipelines
    );
    const lean = migrated.pipelines.find(pipeline => pipeline.id === 'lean');
    expect(lean?.name).toBe('Лёгкий 20/80');
    expect(lean?.stages.map(stage => stage.agentId)).toEqual([
      'outliner',
      'writer',
      'critic',
      'reviser',
      'entityExtractor',
    ]);
  });

  it('не перезаписывает свой пресет и идемпотентна', () => {
    const custom: Pipeline = {
      id: 'pipe_mine',
      name: 'Свой контур',
      stages: withoutLean[0].stages.map(stage => ({ ...stage })),
    };
    const once = migratePipelines(
      { pipelines: [...withoutLean, custom], activePresetId: 'pipe_mine' },
      9,
      initialPipelines
    );
    expect(once.pipelines.find(pipeline => pipeline.id === 'pipe_mine')!.name).toBe('Свой контур');

    const twice = migratePipelines(
      { pipelines: once.pipelines, activePresetId: 'pipe_mine' },
      PIPELINES_SCHEMA_VERSION,
      initialPipelines
    );
    expect(twice.pipelines).toEqual(once.pipelines);
  });
});

describe('миграция статистики API v2 -> v3', () => {
  it('помечает старые записи журнала источником «API» и обнуляет счётчики', () => {
    const migrated = migrateApiStatsV2ToV3<Record<string, unknown>>({
      totalRequests: 2,
      history: [{ id: 'a' }, { id: 'b', source: 'external', savedTokens: 10 }],
    });

    // Денежных полей в контракте больше нет: `externalSavedUsd` не нормализуется.
    expect(migrated).toMatchObject({
      externalRequests: 0,
      externalTokens: 0,
    });
    expect(readPath(migrated, ['externalSavedUsd'])).toBeUndefined();
    expect(readPath(migrated, ['history', 0])).toMatchObject({ id: 'a', source: 'api' });
    // Записи с уже проставленным источником не перезаписываются.
    expect(readPath(migrated, ['history', 1])).toMatchObject({
      id: 'b',
      source: 'external',
      savedTokens: 10,
    });
  });

  it('запускает упорядоченную миграцию, когда сохранённая версия старая', () => {
    const migrated = migrateApiStats<Record<string, unknown>>(
      { totalRequests: 1, history: [{ id: 'x' }] },
      2
    );
    expect(readPath(migrated, ['history', 0])).toMatchObject({ id: 'x', source: 'api' });
    expect(readPath(migrated, ['externalTokens'])).toBe(0);
  });

  it('оставляет текущую v4-нагрузку как есть', () => {
    const current = {
      totalRequests: 1,
      externalRequests: 4,
      externalTokens: 400,
      externalSavedTokens: 400,
      byBook: { 'book-1': { requests: 1 } },
      history: [{ id: 'x', source: 'external' }],
    };
    const migrated = migrateApiStats(current, API_STATS_SCHEMA_VERSION);
    expect(migrated).toEqual(current);
  });
});

describe('миграция статистики API v3 -> v4', () => {
  it('добавляет пустой агрегат по книгам и сохраняет прежние итоги', () => {
    const migrated = migrateApiStats<Record<string, unknown>>(
      {
        totalRequests: 7,
        totalTokens: 1200,
        externalSavedTokens: 400,
        history: [{ id: 'x', source: 'api' }],
      },
      3
    );

    expect(readPath(migrated, ['byBook'])).toEqual({});
    // Старые суммы не теряются: они остаются общим итогом приложения.
    expect(readPath(migrated, ['totalRequests'])).toBe(7);
    expect(readPath(migrated, ['totalTokens'])).toBe(1200);
    expect(readPath(migrated, ['history', 0])).toMatchObject({ id: 'x', source: 'api' });
  });

  it('никогда не заменяет реальный агрегат пустым', () => {
    const current = { totalRequests: 1, byBook: { b: { requests: 3 } } };
    expect(migrateApiStats(current, 3)).toEqual(current);
  });

  it('будущую схему не мигрирует и не штампует текущей', () => {
    expect(() => migrateApiStats({ totalRequests: 1 }, API_STATS_SCHEMA_VERSION + 1)).toThrow();
    expect(() => migratePipelines({ pipelines: [] }, PIPELINES_SCHEMA_VERSION + 1)).toThrow();
    expect(() => migrateLibrary({ overlay: {} }, LIBRARY_SCHEMA_VERSION + 1)).toThrow();
  });
});
